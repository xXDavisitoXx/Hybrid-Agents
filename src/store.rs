use crate::{
    Error, Result,
    office::{Agent, Edit, Item, Office, Room, Status},
    providers::Output,
    providers::{Connection as ProviderConnection, Provider},
    random,
};
use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    net::SocketAddr,
    time::{Duration, Instant},
};
use tokio::sync::oneshot;

#[derive(Clone, Serialize)]
pub struct User {
    pub name: String,
    pub admin: bool,
}

pub struct Store {
    pub db: Connection,
    pub setup: Option<String>,
    sessions: HashMap<String, (Instant, User)>,
    pub attempts: HashMap<std::net::IpAddr, (Instant, u32)>,
    active: Option<(String, oneshot::Sender<()>)>,
}

pub struct Job {
    pub project: i64,
    pub id: String,
    pub agent: Agent,
    pub prompt: String,
    pub cancel: oneshot::Receiver<()>,
}

#[derive(Serialize, Deserialize)]
pub struct Configuration {
    pub version: u8,
    pub offices: Vec<OfficeConfig>,
}

#[derive(Serialize, Deserialize)]
pub struct OfficeConfig {
    name: String,
    #[serde(default)]
    workspace: String,
    items: Vec<Item>,
    #[serde(default = "crate::office::default_rooms")]
    rooms: Vec<Room>,
    agents: Vec<AgentConfig>,
}

#[derive(Serialize, Deserialize)]
struct AgentConfig {
    name: String,
    role: String,
    avatar: u8,
    provider: Provider,
    model: String,
    auto: bool,
    limit: u32,
    #[serde(default)]
    connection: String,
    #[serde(default)]
    workspace: Option<String>,
    #[serde(default)]
    room: Option<String>,
}

impl Store {
    pub fn connections(&self, user: &User) -> Result<Vec<ProviderConnection>> {
        let rows = self
            .db
            .prepare(
                "SELECT id,name,kind,url,api_key FROM connections WHERE owner=?1 ORDER BY rowid",
            )?
            .query_map([&user.name], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, String>(4)?,
                ))
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        rows.into_iter()
            .map(|(id, name, kind, url, api_key)| {
                Ok(ProviderConnection {
                    id,
                    name,
                    kind: serde_json::from_str(&kind)?,
                    url,
                    api_key,
                })
            })
            .collect()
    }
    pub fn connection(&self, user: &User, id: &str) -> Result<ProviderConnection> {
        self.connections(user)?
            .into_iter()
            .find(|c| c.id == id)
            .ok_or(Error::bad("Conexión desconocida"))
    }
    pub fn job_connection(&self, project: i64, id: &str) -> Result<Option<ProviderConnection>> {
        if id.is_empty() {
            return Ok(None);
        }
        let owner: String =
            self.db
                .query_row("SELECT owner FROM projects WHERE id=?1", [project], |r| {
                    r.get(0)
                })?;
        self.connection(
            &User {
                name: owner,
                admin: false,
            },
            id,
        )
        .map(Some)
    }
    pub fn save_connection(
        &mut self,
        user: &User,
        mut c: ProviderConnection,
    ) -> Result<ProviderConnection> {
        if c.id.is_empty() {
            if self.connections(user)?.len() >= 30 {
                return Err(Error::bad("Máximo de 30 conexiones"));
            }
            c.id = random();
        } else {
            let old = self.connection(user, &c.id)?;
            if old.kind != c.kind {
                for (project, _) in self.projects(user)? {
                    if self
                        .load(project)?
                        .agents
                        .iter()
                        .any(|a| a.connection == c.id)
                    {
                        return Err(Error::bad("Desasigna la conexión antes de cambiar su tipo"));
                    }
                }
            }
            if c.api_key.is_empty() {
                c.api_key = old.api_key;
            }
        }
        c.validate()?;
        self.db.execute("INSERT INTO connections(id,owner,name,kind,url,api_key) VALUES(?1,?2,?3,?4,?5,?6) ON CONFLICT(id) DO UPDATE SET name=excluded.name,kind=excluded.kind,url=excluded.url,api_key=excluded.api_key WHERE owner=excluded.owner",
            params![c.id,user.name,c.name,serde_json::to_string(&c.kind)?,c.url,c.api_key])?;
        Ok(c)
    }
    pub fn remove_connection(&mut self, user: &User, id: &str) -> Result<()> {
        for (project, _) in self.projects(user)? {
            let office = self.load(project)?;
            if office.agents.iter().any(|a| a.connection == id) {
                return Err(Error::bad("La conexión está asignada a un agente"));
            }
        }
        if self.db.execute(
            "DELETE FROM connections WHERE id=?1 AND owner=?2",
            params![id, user.name],
        )? == 0
        {
            return Err(Error::bad("Conexión desconocida"));
        }
        Ok(())
    }
    pub fn open(db: Connection) -> Result<Self> {
        db.execute_batch("PRAGMA foreign_keys=ON;
            CREATE TABLE IF NOT EXISTS users(name TEXT PRIMARY KEY,hash TEXT NOT NULL,admin INTEGER NOT NULL);
            CREATE TABLE IF NOT EXISTS projects(id INTEGER PRIMARY KEY,owner TEXT NOT NULL REFERENCES users(name),name TEXT NOT NULL,body TEXT NOT NULL,ready INTEGER NOT NULL);
            CREATE TABLE IF NOT EXISTS office_root(id INTEGER PRIMARY KEY, path TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS settings(id INTEGER PRIMARY KEY,listen TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS connections(id TEXT PRIMARY KEY,owner TEXT NOT NULL REFERENCES users(name),name TEXT NOT NULL,kind TEXT NOT NULL,url TEXT NOT NULL,api_key TEXT NOT NULL DEFAULT '');
            INSERT OR IGNORE INTO settings VALUES(1,'127.0.0.1:8443');")?;
        let empty = db.query_row("SELECT NOT EXISTS(SELECT 1 FROM users)", [], |r| {
            r.get::<_, bool>(0)
        })?;
        let mut store = Self {
            db,
            setup: empty.then(|| random()[..12].to_string()),
            sessions: HashMap::new(),
            attempts: HashMap::new(),
            active: None,
        };
        let ids = store
            .db
            .prepare("SELECT id FROM projects")?
            .query_map([], |r| r.get(0))?
            .collect::<rusqlite::Result<Vec<i64>>>()?;
        for id in ids {
            let mut office = store.load(id)?;
            let mut changed = false;
            for t in &mut office.tasks {
                if t.status == Status::Running {
                    t.status = Status::Interrupted;
                    changed = true;
                }
            }
            if changed || office.next_job().is_some() {
                office.paused = true;
                store.save(id, &mut office)?;
            }
        }
        Ok(store)
    }

    pub fn listen(&self) -> Result<SocketAddr> {
        self.db
            .query_row("SELECT listen FROM settings WHERE id=1", [], |row| {
                row.get::<_, String>(0)
            })?
            .parse()
            .map_err(|_| Error::internal())
    }

    pub fn configured_office_root(&self) -> Result<Option<String>> {
        Ok(self
            .db
            .query_row("SELECT path FROM office_root WHERE id=1", [], |row| {
                row.get(0)
            })
            .optional()?)
    }

    pub fn create_user(
        &mut self,
        user: &User,
        hash: String,
        name: String,
        workspace: String,
    ) -> Result<Option<std::path::PathBuf>> {
        let initial = self.setup.is_some();
        let root = if initial {
            std::path::PathBuf::from(crate::office::setup_workspace_path(&workspace)?)
        } else {
            crate::office::office_root()?
        };
        let tx = self.db.transaction()?;
        if tx.execute(
            "INSERT OR IGNORE INTO users VALUES(?1,?2,?3)",
            params![user.name, hash, user.admin],
        )? == 0
        {
            return Err(Error::bad("Usuario existente"));
        }
        Office::create_in(name, &root, |office| {
            tx.execute(
                "INSERT INTO projects(owner,name,body,ready) VALUES(?1,?2,?3,0)",
                params![user.name, office.name, serde_json::to_string(office)?],
            )?;
            if initial {
                tx.execute("INSERT INTO office_root VALUES(1,?1)", [root.to_str()])?;
            }
            tx.commit()?;
            Ok(())
        })?;
        self.setup = None;
        Ok(initial.then_some(root))
    }
    pub fn session(&mut self, user: User) -> String {
        self.sessions
            .retain(|_, (expiry, _)| *expiry > Instant::now());
        let token = random();
        self.sessions.insert(
            token.clone(),
            (Instant::now() + Duration::from_secs(43200), user),
        );
        token
    }
    pub fn auth(&self, token: &str) -> Result<User> {
        self.sessions
            .get(token)
            .filter(|(expiry, _)| *expiry > Instant::now())
            .map(|(_, u)| u.clone())
            .ok_or(Error::auth())
    }
    pub fn logout(&mut self, token: &str) {
        self.sessions.remove(token);
    }
    pub fn projects(&self, user: &User) -> Result<Vec<(i64, String)>> {
        Ok(self
            .db
            .prepare("SELECT id,name FROM projects WHERE owner=?1 ORDER BY id")?
            .query_map([&user.name], |r| Ok((r.get(0)?, r.get(1)?)))?
            .collect::<rusqlite::Result<_>>()?)
    }
    pub fn create(&self, user: &User, name: String) -> Result<i64> {
        if self.projects(user)?.len() >= 50 {
            return Err(Error::bad("Máximo de 50 proyectos"));
        }
        let root = crate::office::office_root()?;
        Office::create_in(name, &root, |office| {
            self.db.execute(
                "INSERT INTO projects(owner,name,body,ready) VALUES(?1,?2,?3,0)",
                params![user.name, office.name, serde_json::to_string(office)?],
            )?;
            Ok(self.db.last_insert_rowid())
        })
    }
    pub fn export_config(&self, user: &User) -> Result<Configuration> {
        let offices = self
            .projects(user)?
            .into_iter()
            .map(|(id, _)| {
                let office = self.load(id)?;
                Ok(OfficeConfig {
                    name: office.name,
                    workspace: office.workspace,
                    items: office.items,
                    rooms: office.rooms,
                    agents: office
                        .agents
                        .into_iter()
                        .map(|a| AgentConfig {
                            name: a.name,
                            role: a.role,
                            avatar: a.avatar,
                            provider: a.provider,
                            model: a.model,
                            auto: a.auto,
                            limit: a.limit,
                            connection: a.connection,
                            workspace: a.workspace,
                            room: a.room,
                        })
                        .collect(),
                })
            })
            .collect::<Result<Vec<_>>>()?;
        Ok(Configuration {
            version: 1,
            offices,
        })
    }
    pub fn import_config(
        &mut self,
        user: &User,
        config: Configuration,
    ) -> Result<Vec<(i64, String)>> {
        if config.version != 1
            || config.offices.is_empty()
            || config.offices.len() + self.projects(user)?.len() > 50
        {
            return Err(Error::bad(
                "Formato inválido o máximo de 50 oficinas alcanzado",
            ));
        }
        let fallback = self
            .projects(user)?
            .first()
            .map(|(id, _)| self.load(*id).map(|o| o.workspace.clone()))
            .transpose()?
            .unwrap_or_default();
        let mut prepared = Vec::with_capacity(config.offices.len());
        for entry in config.offices {
            if entry.agents.len() > 24 {
                return Err(Error::bad("Máximo de 24 agentes por oficina"));
            }
            let workspace = if entry.workspace.is_empty() {
                fallback.clone()
            } else {
                entry.workspace
            };
            let mut office = Office::new(entry.name, workspace)?;
            office.agents.clear();
            office.edit(Edit::Layout {
                items: entry.items,
                rooms: Some(entry.rooms),
            })?;
            for a in entry.agents {
                let connection = if a.connection.is_empty()
                    || self
                        .connection(user, &a.connection)
                        .is_ok_and(|c| c.kind == a.provider)
                {
                    a.connection
                } else {
                    String::new()
                };
                office.edit(Edit::Save {
                    agent: Agent {
                        id: String::new(),
                        name: a.name,
                        role: a.role,
                        avatar: a.avatar,
                        provider: a.provider,
                        model: a.model,
                        auto: a.auto,
                        limit: a.limit,
                        connection,
                        workspace: a.workspace,
                        room: a.room,
                    },
                })?;
            }
            office.paused = true;
            prepared.push(office);
        }
        for office in &prepared {
            office.ensure_room_folders()?;
        }
        let tx = self.db.transaction()?;
        let mut created = Vec::with_capacity(prepared.len());
        for office in prepared {
            tx.execute(
                "INSERT INTO projects(owner,name,body,ready) VALUES(?1,?2,?3,0)",
                params![user.name, office.name, serde_json::to_string(&office)?],
            )?;
            created.push((tx.last_insert_rowid(), office.name));
        }
        tx.commit()?;
        Ok(created)
    }
    pub fn access(&self, user: &User, id: i64) -> Result<Office> {
        if !self.projects(user)?.iter().any(|(i, _)| *i == id) {
            return Err(Error::denied());
        }
        let office = self.load(id)?;
        office.ensure_room_folders()?;
        Ok(office)
    }
    fn load(&self, id: i64) -> Result<Office> {
        let body: String =
            self.db
                .query_row("SELECT body FROM projects WHERE id=?1", [id], |r| r.get(0))?;
        Ok(serde_json::from_str(&body)?)
    }
    pub fn save(&mut self, id: i64, o: &mut Office) -> Result<()> {
        o.cancel_blocked_room_tasks();
        o.revision += 1;
        self.db.execute(
            "UPDATE projects SET name=?1,body=?2,ready=?3 WHERE id=?4",
            params![
                o.name,
                serde_json::to_string(o)?,
                o.next_job().is_some(),
                id
            ],
        )?;
        if let Some((task, _)) = &self.active
            && o.tasks
                .iter()
                .any(|t| t.id == *task && t.status == Status::Cancelled)
            && let Some((_, tx)) = self.active.take()
        {
            let _ = tx.send(());
        }
        Ok(())
    }
    pub fn claim(&mut self) -> Result<Option<Job>> {
        let project: Option<i64> =
            self.db
                .query_row("SELECT min(id) FROM projects WHERE ready", [], |r| r.get(0))?;
        let Some(project) = project else {
            return Ok(None);
        };
        let mut office = self.load(project)?;
        office.ensure_room_folders()?;
        let (id, agent, prompt) = office.next_job().ok_or(Error::internal())?;
        let task = office
            .tasks
            .iter_mut()
            .find(|t| t.id == id)
            .ok_or(Error::internal())?;
        task.status = Status::Running;
        self.save(project, &mut office)?;
        let (tx, cancel) = oneshot::channel();
        self.active = Some((id.clone(), tx));
        Ok(Some(Job {
            project,
            id,
            agent,
            prompt,
            cancel,
        }))
    }
    pub fn finish(&mut self, project: i64, id: String, out: Result<Output>) -> Result<()> {
        self.active = None;
        let mut o = self.load(project)?;
        if let Some(t) = o
            .tasks
            .iter_mut()
            .find(|t| t.id == id && t.status == Status::Running)
        {
            match out {
                Ok(data) => {
                    t.result = data.text;
                    t.tokens = data.tokens;
                    t.status = Status::Done;
                }
                Err(e) => {
                    t.result = e.1.into();
                    t.status = Status::Failed;
                }
            }
            self.save(project, &mut o)?;
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn test_workspace() -> String {
        let path = std::env::current_dir()
            .unwrap()
            .join("target")
            .join("store-test-workspaces")
            .join(random());
        std::fs::create_dir_all(&path).unwrap();
        path.to_str().unwrap().to_owned()
    }

    #[test]
    fn setup_saves_the_shared_directory_and_creates_the_named_office_with_rooms() {
        let mut store = Store::open(Connection::open_in_memory().unwrap()).unwrap();
        let user = User {
            name: "admin".into(),
            admin: true,
        };
        let root = test_workspace();
        assert!(
            store
                .create_user(&user, "hash".into(), "../Fuera".into(), root.clone())
                .is_err()
        );
        assert!(store.setup.is_some());
        assert!(store.configured_office_root().unwrap().is_none());

        store
            .create_user(&user, "hash".into(), "Estudio Norte".into(), root.clone())
            .unwrap();
        assert_eq!(
            store.configured_office_root().unwrap().as_deref(),
            Some(root.as_str())
        );
        let projects = store.projects(&user).unwrap();
        assert_eq!(projects[0].1, "Estudio Norte");
        let office = store.access(&user, projects[0].0).unwrap();
        let folder = std::path::Path::new(&root).join("Estudio Norte");
        assert_eq!(std::path::Path::new(&office.workspace), folder);
        assert!(
            office
                .rooms
                .iter()
                .all(|room| folder.join(&room.name).is_dir())
        );
    }

    #[test]
    fn connection_is_private_and_cannot_be_removed_while_assigned() {
        let mut store = Store::open(Connection::open_in_memory().unwrap()).unwrap();
        let user = User {
            name: "admin".into(),
            admin: true,
        };
        store
            .create_user(&user, "hash".into(), "Mi oficina".into(), test_workspace())
            .unwrap();
        let c = store
            .save_connection(
                &user,
                ProviderConnection {
                    id: String::new(),
                    name: "Ollama principal".into(),
                    kind: Provider::Ollama,
                    url: "http://127.0.0.1:11434/api".into(),
                    api_key: "secret".into(),
                },
            )
            .unwrap();
        assert!(!serde_json::to_string(&c).unwrap().contains("secret"));
        let project = store.projects(&user).unwrap()[0].0;
        let mut office = store.access(&user, project).unwrap();
        let mut agent = office.agents[0].clone();
        agent.provider = Provider::Ollama;
        agent.connection = c.id.clone();
        office.edit(Edit::Save { agent }).unwrap();
        store.save(project, &mut office).unwrap();
        assert!(store.remove_connection(&user, &c.id).is_err());
        assert!(
            store
                .save_connection(
                    &user,
                    ProviderConnection {
                        kind: Provider::Llama,
                        ..c
                    }
                )
                .is_err()
        );
    }

    #[test]
    fn configuration_round_trip_keeps_profiles_and_layout_without_tasks() {
        let mut store = Store::open(Connection::open_in_memory().unwrap()).unwrap();
        let user = User {
            name: "admin".into(),
            admin: true,
        };
        store
            .create_user(&user, "hash".into(), "Mi oficina".into(), test_workspace())
            .unwrap();
        let id = store.projects(&user).unwrap()[0].0;
        let mut office = store.access(&user, id).unwrap();
        let mut agent = office.agents[0].clone();
        agent.workspace = Some(
            std::env::current_dir()
                .unwrap()
                .to_str()
                .unwrap()
                .to_owned(),
        );
        office.edit(Edit::Save { agent }).unwrap();
        office
            .edit(Edit::Layout {
                rooms: None,
                items: vec![Item {
                    x: 3,
                    y: 4,
                    kind: "plant".into(),
                    text: None,
                }],
            })
            .unwrap();
        office
            .edit(Edit::Assign {
                agent: office.agents[0].id.clone(),
                prompt: "secreto".into(),
                parent: None,
                manual: false,
                room: None,
            })
            .unwrap();
        store.save(id, &mut office).unwrap();
        let config = store.export_config(&user).unwrap();
        let created = store.import_config(&user, config).unwrap();
        let copy = store.access(&user, created[0].0).unwrap();
        assert_eq!(copy.items.len(), 1);
        assert_eq!(copy.agents.len(), 6);
        assert_eq!(copy.workspace, office.workspace);
        assert_eq!(copy.agents[0].workspace, office.agents[0].workspace);
        assert_ne!(copy.agents[0].id, office.agents[0].id);
        assert!(copy.tasks.is_empty());
        assert!(copy.paused);
    }

    #[test]
    fn invalid_import_does_not_create_any_offices() {
        let mut store = Store::open(Connection::open_in_memory().unwrap()).unwrap();
        let user = User {
            name: "admin".into(),
            admin: true,
        };
        store
            .create_user(&user, "hash".into(), "Mi oficina".into(), test_workspace())
            .unwrap();
        let mut config = store.export_config(&user).unwrap();
        config.offices.push(OfficeConfig {
            rooms: vec![],
            name: "Inválida".into(),
            workspace: test_workspace(),
            items: vec![Item {
                x: 45,
                y: 5,
                kind: "desk".into(),
                text: None,
            }],
            agents: vec![],
        });
        assert!(store.import_config(&user, config).is_err());
        assert_eq!(store.projects(&user).unwrap().len(), 1);
    }
}
