use crate::{Error, Result, providers::Provider, random};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::{
    path::{Path, PathBuf},
    sync::OnceLock,
};

static WORKSPACE_ROOT: OnceLock<PathBuf> = OnceLock::new();
static OFFICE_ROOT: OnceLock<PathBuf> = OnceLock::new();

pub fn set_office_root(root: PathBuf) {
    let _ = OFFICE_ROOT.set(root);
}

pub fn office_root() -> Result<PathBuf> {
    OFFICE_ROOT.get().cloned().map_or_else(workspace_root, Ok)
}

pub fn setup_workspace_path(value: &str) -> Result<String> {
    if std::env::var_os("HYBRID_WORKSPACE_ROOT").is_some() {
        workspace_path(value)
    } else {
        absolute_directory(value)
    }
}

pub fn workspace_root() -> Result<PathBuf> {
    WORKSPACE_ROOT
        .get()
        .cloned()
        .map(Ok)
        .unwrap_or_else(|| std::env::current_dir().map_err(|_| Error::internal()))
}

pub fn configure_workspace_root(data_dir: &Path) -> Result<PathBuf> {
    let root = if let Ok(value) = std::env::var("HYBRID_WORKSPACE_ROOT") {
        PathBuf::from(value)
    } else {
        let root = data_dir.join("workspaces");
        std::fs::create_dir_all(&root)
            .map_err(|_| Error::bad("No se puede crear la raíz de workspaces"))?;
        root
    };
    let root =
        std::fs::canonicalize(root).map_err(|_| Error::bad("La raíz de workspaces no existe"))?;
    if !root.is_dir() {
        return Err(Error::bad("La raíz de workspaces debe ser una carpeta"));
    }
    let _ = WORKSPACE_ROOT.set(root.clone());
    Ok(root)
}

fn absolute_directory(value: &str) -> Result<String> {
    if value.len() > 4096 || value.chars().any(char::is_control) || !Path::new(value).is_absolute()
    {
        return Err(Error::bad("Introduce una ruta absoluta de workspace"));
    }
    let path = std::fs::canonicalize(value)
        .map_err(|_| Error::bad("La carpeta del workspace no existe o no es accesible"))?;
    if !path.is_dir() {
        return Err(Error::bad("El workspace debe ser una carpeta"));
    }
    path.to_str()
        .map(str::to_owned)
        .ok_or(Error::bad("La ruta del workspace debe ser texto UTF-8"))
}

pub fn workspace_path(value: &str) -> Result<String> {
    let value = absolute_directory(value)?;
    let path = Path::new(&value);
    if !path.starts_with(workspace_root()?)
        && !OFFICE_ROOT.get().is_some_and(|root| path.starts_with(root))
    {
        return Err(Error::bad(
            "El workspace debe estar dentro de la raíz permitida del servidor",
        ));
    }
    Ok(value)
}

#[derive(Clone, Serialize, Deserialize)]
pub struct Agent {
    pub id: String,
    pub name: String,
    pub role: String,
    pub avatar: u8,
    pub provider: Provider,
    #[serde(default)]
    pub connection: String,
    pub model: String,
    pub auto: bool,
    pub limit: u32,
    #[serde(default)]
    pub workspace: Option<String>,
    #[serde(default)]
    pub room: Option<String>,
}

#[derive(Clone, Copy, PartialEq, Debug, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Status {
    Pending,
    Running,
    Done,
    Failed,
    Cancelled,
    Interrupted,
}

#[derive(Serialize, Deserialize)]
pub struct Task {
    #[serde(default)]
    pub room: Option<String>,
    pub id: String,
    pub agent: String,
    pub name: String,
    pub prompt: String,
    pub parent: Option<String>,
    pub status: Status,
    pub manual: bool,
    pub result: String,
    pub tokens: Option<u64>,
    pub model: String,
    pub provider: Provider,
}

#[derive(Serialize, Deserialize, Clone)]
pub struct Item {
    pub x: u8,
    pub y: u8,
    pub kind: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
}

#[derive(Clone, Serialize, Deserialize)]
pub struct Room {
    pub id: String,
    pub name: String,
    pub x: u8,
    pub y: u8,
    pub width: u8,
    pub height: u8,
}

pub(crate) fn default_rooms() -> Vec<Room> {
    [
        ("meeting", "Reuniones", 0, 0, 10, 9),
        ("management", "Dirección", 11, 0, 11, 9),
        ("vice-presidency", "Vicepresidencia", 23, 0, 8, 9),
        ("cafe", "Cafetería", 32, 0, 5, 9),
        ("games", "Sala de juegos", 0, 11, 10, 9),
        ("team", "Sala de equipo", 11, 11, 20, 9),
        ("development", "Desarrollo", 38, 0, 7, 9),
        ("editing", "Edición", 38, 11, 7, 9),
        ("reception", "Recepción", 32, 11, 5, 9),
    ]
    .into_iter()
    .map(|(id, name, x, y, width, height)| Room {
        id: id.into(),
        name: name.into(),
        x,
        y,
        width,
        height,
    })
    .collect()
}

fn valid_room_name(name: &str) -> bool {
    valid(name, 128)
        && name.chars().count() <= 32
        && name.trim() == name
        && !name.starts_with('.')
        && !name.contains(['/', '\\', ':'])
}

fn room_folder(workspace: &str, room: &Room) -> PathBuf {
    Path::new(workspace).join(&room.name)
}

#[derive(Serialize, Deserialize)]
pub struct Office {
    pub name: String,
    #[serde(default)]
    pub workspace: String,
    pub agents: Vec<Agent>,
    pub tasks: Vec<Task>,
    pub items: Vec<Item>,
    #[serde(default = "default_rooms")]
    pub rooms: Vec<Room>,
    pub paused: bool,
    pub revision: u64,
}

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "snake_case")]
pub enum Edit {
    Save {
        agent: Agent,
    },
    Remove {
        id: String,
    },
    Layout {
        items: Vec<Item>,
        rooms: Option<Vec<Room>>,
    },
    Assign {
        agent: String,
        prompt: String,
        parent: Option<String>,
        manual: bool,
        room: Option<String>,
    },
    AssignRoom {
        room: String,
        participants: Vec<String>,
        prompt: String,
    },
    Start {
        id: String,
    },
    Cancel {
        id: String,
    },
    Forget {
        id: String,
    },
    Pause {
        paused: bool,
    },
    Rename {
        name: String,
    },
    Workspace {
        workspace: String,
    },
}

pub fn valid(s: &str, n: usize) -> bool {
    !s.trim().is_empty() && s.len() <= n && !s.chars().any(char::is_control)
}

impl Office {
    pub fn new(name: String, workspace: String) -> Result<Self> {
        if !valid(&name, 60) {
            return Err(Error::bad("Nombre de proyecto inválido"));
        }
        Ok(Self::with_workspace(name, workspace_path(&workspace)?))
    }

    pub fn create_in<T>(
        name: String,
        root: &Path,
        save: impl FnOnce(&Self) -> Result<T>,
    ) -> Result<T> {
        let name = name.trim().to_owned();
        if !valid(&name, 60)
            || name.starts_with('.')
            || name.ends_with('.')
            || name.contains(['/', '\\', ':', '*', '?', '"', '<', '>', '|'])
        {
            return Err(Error::bad(
                "Usa un nombre de oficina válido como nombre de carpeta",
            ));
        }
        if std::fs::canonicalize(root).as_deref().ok() != Some(root) {
            return Err(Error::bad(
                "La carpeta del workspace no existe o no es accesible",
            ));
        }
        let path = root.join(&name);
        let workspace = path
            .to_str()
            .ok_or(Error::bad("Ruta de workspace inválida"))?;
        std::fs::create_dir(&path).map_err(|e| {
            if e.kind() == std::io::ErrorKind::AlreadyExists {
                Error::bad("Ya existe una carpeta con el nombre de la oficina")
            } else {
                Error::bad("No se pudo crear la carpeta de la oficina")
            }
        })?;
        let office = Self::with_workspace(name, workspace.to_owned());
        let result = office
            .create_room_folders(workspace)
            .and_then(|()| save(&office));
        if result.is_err() {
            for room in &office.rooms {
                let _ = std::fs::remove_dir(room_folder(workspace, room));
            }
            let _ = std::fs::remove_dir(path);
        }
        result
    }

    fn with_workspace(name: String, workspace: String) -> Self {
        let agents = [
            ("Vera", "Coordinación"),
            ("Leo", "Desarrollo"),
            ("Mía", "Diseño"),
            ("Noah", "Análisis"),
            ("Ada", "Calidad"),
            ("Kai", "Documentación"),
        ]
        .into_iter()
        .enumerate()
        .map(|(i, (name, role))| Agent {
            id: random(),
            name: name.into(),
            role: role.into(),
            avatar: i as u8,
            provider: Provider::Llama,
            connection: String::new(),
            model: "Qwen3.5-9B-Q5_K_M".into(),
            auto: false,
            limit: 1024,
            workspace: None,
            room: None,
        })
        .collect();
        Self {
            name,
            workspace,
            agents,
            tasks: vec![],
            items: vec![],
            rooms: default_rooms(),
            paused: false,
            revision: 0,
        }
    }
    pub fn ensure_room_folders(&self) -> Result<()> {
        if self.rooms.is_empty() || self.workspace.is_empty() {
            return Ok(());
        }
        self.create_room_folders(&workspace_path(&self.workspace)?)
    }

    fn create_room_folders(&self, workspace: &str) -> Result<()> {
        for room in &self.rooms {
            if !valid_room_name(&room.name) {
                return Err(Error::bad(
                    "Usa un nombre de sala único y válido como nombre de carpeta",
                ));
            }
            let path = room_folder(workspace, room);
            match std::fs::create_dir(&path) {
                Ok(()) => (),
                Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => (),
                Err(_) => return Err(Error::bad("No se pudo crear la carpeta de la sala")),
            }
            if !std::fs::symlink_metadata(&path).is_ok_and(|m| m.is_dir()) {
                return Err(Error::bad(
                    "La carpeta de la sala debe ser un directorio real",
                ));
            }
        }
        Ok(())
    }
    pub fn edit(&mut self, edit: Edit) -> Result<()> {
        match edit {
            Edit::Rename { name } => {
                if !valid(&name, 60) {
                    return Err(Error::bad("Nombre inválido"));
                }
                self.name = name;
            }
            Edit::Workspace { workspace } => self.workspace = workspace_path(&workspace)?,
            Edit::Save { mut agent } => {
                if !valid(&agent.name, 40)
                    || !valid(&agent.role, 240)
                    || !valid(&agent.model, 180)
                    || agent.avatar >= 12
                    || !(64..=4096).contains(&agent.limit)
                {
                    return Err(Error::bad("Revisa el perfil y el límite de salida"));
                }
                if agent
                    .room
                    .as_ref()
                    .is_some_and(|id| !self.rooms.iter().any(|r| &r.id == id))
                {
                    return Err(Error::bad("Sala desconocida"));
                }
                if self.tasks.iter().any(|t| {
                    t.agent == agent.id
                        && t.room.is_some()
                        && t.room != agent.room
                        && matches!(t.status, Status::Pending | Status::Running)
                }) {
                    return Err(Error::bad("Hay tareas de sala activas"));
                }
                agent.workspace = agent.workspace.as_deref().map(workspace_path).transpose()?;
                if agent.id.is_empty() {
                    if self.agents.len() >= 24 {
                        return Err(Error::bad("Máximo de 24 agentes"));
                    }
                    agent.id = random();
                    self.agents.push(agent);
                } else {
                    let old = self
                        .agents
                        .iter_mut()
                        .find(|a| a.id == agent.id)
                        .ok_or(Error::bad("Agente desconocido"))?;
                    if (old.provider != agent.provider
                        || old.connection != agent.connection
                        || old.model != agent.model)
                        && self
                            .tasks
                            .iter()
                            .any(|t| t.agent == old.id && t.status == Status::Pending)
                    {
                        return Err(Error::bad(
                            "Cancela o completa las tareas pendientes antes de cambiar de modelo",
                        ));
                    }
                    *old = agent;
                }
            }
            Edit::Remove { id } => {
                if self
                    .tasks
                    .iter()
                    .any(|t| t.agent == id && matches!(t.status, Status::Running | Status::Pending))
                {
                    return Err(Error::bad("Hay tareas activas de este agente"));
                }
                self.agents.retain(|a| a.id != id);
            }
            Edit::Layout { items, rooms } => {
                let mut positions = HashSet::new();
                if items.len() > 200
                    || items.iter().any(|i| {
                        let width = match i.kind.as_str() {
                            "boardTable" => 6,
                            "executiveDesk" => 5,
                            "conferenceScreen" => 4,
                            "officeDesk" => 3,
                            "workstation" | "meetingTable" => 2,
                            _ => 1,
                        };
                        i.x >= 45
                            || i.y >= 20
                            || i.x as usize + width > 45
                            || (i.kind == "sign"
                                && !i.text.as_deref().is_some_and(|text| {
                                    valid(text, 128) && text.chars().count() <= 32
                                }))
                            || (i.kind != "sign" && i.text.is_some())
                            || !matches!(
                                i.kind.as_str(),
                                "plant"
                                    | "books"
                                    | "lamp"
                                    | "readingLamp"
                                    | "speaker"
                                    | "chair"
                                    | "box"
                                    | "wood"
                                    | "tile"
                                    | "carpet"
                                    | "boardCarpet"
                                    | "executiveCarpet"
                                    | "empty"
                                    | "wall"
                                    | "desk"
                                    | "workstation"
                                    | "officeDesk"
                                    | "executiveDesk"
                                    | "boardTable"
                                    | "executiveChair"
                                    | "conferenceScreen"
                                    | "microphone"
                                    | "meetingTable"
                                    | "sofa"
                                    | "cabinet"
                                    | "sideTable"
                                    | "fridge"
                                    | "microwave"
                                    | "counter"
                                    | "coffee"
                                    | "tv"
                                    | "camera"
                                    | "tablet"
                                    | "console"
                                    | "dartboard"
                                    | "cup"
                                    | "arcade"
                                    | "billiards"
                                    | "glass"
                                    | "window"
                                    | "door"
                                    | "rug"
                                    | "sign"
                            )
                            || !(0..width).all(|dx| positions.insert((i.x + dx as u8, i.y)))
                    })
                {
                    return Err(Error::bad("Distribución inválida"));
                }
                if let Some(rooms) = rooms {
                    let mut ids = HashSet::new();
                    let mut tiles = HashSet::new();
                    let mut names = HashSet::new();
                    if rooms.iter().any(|room| {
                        !valid_room_name(&room.name) || !names.insert(room.name.to_lowercase())
                    }) {
                        return Err(Error::bad(
                            "Usa un nombre de sala único y válido como nombre de carpeta",
                        ));
                    }
                    if rooms.len() > 32
                        || rooms.iter().any(|r| {
                            let right = u16::from(r.x) + u16::from(r.width);
                            let bottom = u16::from(r.y) + u16::from(r.height);
                            !valid(&r.id, 64)
                                || !ids.insert(r.id.as_str())
                                || r.width == 0
                                || r.height == 0
                                || right > 45
                                || bottom > 20
                                || !(r.y..bottom as u8)
                                    .all(|y| (r.x..right as u8).all(|x| tiles.insert((x, y))))
                        })
                    {
                        return Err(Error::bad(
                            "Los límites de las salas deben estar dentro del mapa y no solaparse",
                        ));
                    }
                    if self.tasks.iter().any(|t| {
                        matches!(t.status, Status::Pending | Status::Running)
                            && t.room.as_deref().is_some_and(|id| !ids.contains(id))
                    }) {
                        return Err(Error::bad("Hay tareas de sala activas"));
                    }
                    for agent in &mut self.agents {
                        if agent.room.as_deref().is_some_and(|id| !ids.contains(id)) {
                            agent.room = None;
                        }
                    }
                    for task in &mut self.tasks {
                        if task.room.as_deref().is_some_and(|id| !ids.contains(id)) {
                            task.room = None;
                        }
                    }
                    self.rooms = rooms;
                }
                self.items = items;
            }
            Edit::Assign {
                agent,
                prompt,
                parent,
                manual,
                room,
            } => {
                let a = self
                    .agents
                    .iter()
                    .find(|a| a.id == agent)
                    .ok_or(Error::bad("Selecciona un agente"))?;
                if self.tasks.len() >= 100 || prompt.trim().is_empty() || prompt.len() > 12000 {
                    return Err(Error::bad(
                        "Máximo 100 tareas por proyecto y 12 KB por mensaje",
                    ));
                }
                if let Some(id) = &parent
                    && !self.tasks.iter().any(|t| {
                        &t.id == id
                            && matches!(t.status, Status::Done | Status::Pending | Status::Running)
                    })
                {
                    return Err(Error::bad("Dependencia inválida"));
                }
                if room.is_some() && a.room != room {
                    return Err(Error::bad("Selecciona un agente de la sala"));
                }
                self.tasks.push(Task {
                    room,
                    id: random(),
                    agent,
                    name: a.name.clone(),
                    prompt,
                    parent,
                    manual,
                    status: Status::Pending,
                    result: String::new(),
                    tokens: None,
                    model: a.model.clone(),
                    provider: a.provider,
                });
            }
            Edit::AssignRoom {
                room,
                participants,
                prompt,
            } => {
                let mut unique = HashSet::new();
                if participants.len() < 2
                    || participants.iter().any(|id| {
                        !unique.insert(id)
                            || !self
                                .agents
                                .iter()
                                .any(|a| a.id == *id && a.room.as_ref() == Some(&room))
                    })
                {
                    return Err(Error::bad("Selecciona al menos dos agentes de la sala"));
                }
                if self.tasks.len() + participants.len() > 100
                    || prompt.trim().is_empty()
                    || prompt.len() > 12000
                {
                    return Err(Error::bad(
                        "Máximo 100 tareas por proyecto y 12 KB por mensaje",
                    ));
                }
                let mut parent = None;
                for agent in participants {
                    self.edit(Edit::Assign {
                        agent,
                        prompt: prompt.clone(),
                        parent,
                        manual: true,
                        room: Some(room.clone()),
                    })?;
                    parent = self.tasks.last().map(|t| t.id.clone());
                }
            }
            Edit::Start { id } => self.task(&id, &[Status::Pending])?.manual = true,
            Edit::Cancel { id } => {
                self.task(&id, &[Status::Pending, Status::Running])?.status = Status::Cancelled
            }
            Edit::Forget { id } => {
                if self.tasks.iter().any(|t| {
                    t.parent.as_ref() == Some(&id)
                        || (t.id == id && matches!(t.status, Status::Running | Status::Pending))
                }) {
                    return Err(Error::bad("Hay trabajo activo o dependiente"));
                }
                self.tasks.retain(|t| t.id != id);
            }
            Edit::Pause { paused } => self.paused = paused,
        }
        Ok(())
    }
    fn task(&mut self, id: &str, states: &[Status]) -> Result<&mut Task> {
        self.tasks
            .iter_mut()
            .find(|t| t.id == id && states.contains(&t.status))
            .ok_or(Error::bad("La tarea ya no está disponible"))
    }
    pub fn cancel_blocked_room_tasks(&mut self) {
        let mut stopped = HashSet::new();
        // Dependencies are always added before their descendants.
        for task in &mut self.tasks {
            if task.room.is_some()
                && task.status == Status::Pending
                && task
                    .parent
                    .as_deref()
                    .is_some_and(|id| stopped.contains(id))
            {
                task.status = Status::Cancelled;
            }
            if matches!(
                task.status,
                Status::Failed | Status::Cancelled | Status::Interrupted
            ) {
                stopped.insert(task.id.as_str());
            }
        }
    }

    pub fn next_job(&self) -> Option<(String, Agent, String)> {
        if self.paused {
            return None;
        }
        self.tasks
            .iter()
            .filter(|t| t.status == Status::Pending)
            .find_map(|t| {
                let a = self
                    .agents
                    .iter()
                    .find(|a| a.id == t.agent && (a.auto || t.manual))?;
                let mut prompt = t.prompt.clone();
                if let Some(id) = &t.parent {
                    let parent = self
                        .tasks
                        .iter()
                        .find(|q| q.id == *id && q.status == Status::Done)?;
                    prompt.push_str("\n\nEntrega anterior como referencia:\n");
                    prompt.extend(parent.result.chars().take(10000));
                }
                if let Some(room) = &t.room {
                    prompt.push_str("\n\nColaboración de sala: contribuye a la tarea según tu rol. Usa las entregas como referencia.");
                    for previous in self.tasks.iter().rev().filter(|q| {
                        q.room.as_ref() == Some(room) && q.status == Status::Done
                            && q.agent != t.agent && Some(&q.id) != t.parent.as_ref()
                    }).take(3) {
                        prompt.push_str("\n\nEntrega compartida de ");
                        prompt.push_str(&previous.name);
                        prompt.push_str(":\n");
                        prompt.extend(previous.result.chars().take(2000));
                    }
                }
                let mut selected = a.clone();
                if !self.workspace.is_empty()
                    && let Some(room) = self.rooms.iter().find(|room| Some(&room.id) == a.room.as_ref())
                {
                    selected.workspace = room_folder(&self.workspace, room).to_str().map(str::to_owned);
                } else if selected.workspace.is_none() && !self.workspace.is_empty() {
                    selected.workspace = Some(self.workspace.clone());
                }
                Some((t.id.clone(), selected, prompt))
            })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn test_workspace() -> String {
        std::env::current_dir()
            .unwrap()
            .to_str()
            .unwrap()
            .to_owned()
    }
    #[test]
    fn workspace_requires_an_existing_absolute_directory() {
        assert!(workspace_path("relative/path").is_err());
        assert!(workspace_path("/missing/hybrid-agents-workspace").is_err());
        assert!(workspace_path(&test_workspace()).is_ok());
    }
    #[test]
    fn agent_uses_current_office_workspace_unless_overridden() {
        let first = test_workspace();
        let second = std::env::current_dir()
            .unwrap()
            .join("src")
            .to_str()
            .unwrap()
            .to_owned();
        let mut office = Office::new("Test".into(), first.clone()).unwrap();
        office
            .edit(Edit::Assign {
                agent: office.agents[0].id.clone(),
                parent: None,
                prompt: "informe".into(),
                manual: true,
                room: None,
            })
            .unwrap();
        assert_eq!(
            office.next_job().unwrap().1.workspace.as_deref(),
            Some(office.workspace.as_str())
        );
        office
            .edit(Edit::Workspace {
                workspace: second.clone(),
            })
            .unwrap();
        assert_eq!(
            office.next_job().unwrap().1.workspace.as_deref(),
            Some(office.workspace.as_str())
        );
        let mut agent = office.agents[0].clone();
        agent.workspace = Some(first);
        office.edit(Edit::Save { agent }).unwrap();
        assert_eq!(
            office.next_job().unwrap().1.workspace,
            office.agents[0].workspace
        );
    }
    #[test]
    fn layout_allows_editing_the_executive_suite() {
        let mut office = Office::new("Test".into(), test_workspace()).unwrap();
        let layout = |x, y| Edit::Layout {
            rooms: None,
            items: vec![Item {
                x,
                y,
                kind: "chair".into(),
                text: None,
            }],
        };
        for (x, y) in [(10, 0), (16, 5), (22, 8)] {
            assert!(office.edit(layout(x, y)).is_ok());
        }
        for (x, y) in [(3, 4), (9, 8), (23, 8), (16, 9), (42, 15)] {
            assert!(office.edit(layout(x, y)).is_ok());
        }
        assert!(office.edit(layout(44, 15)).is_ok());
        assert!(office.edit(layout(45, 15)).is_err());
    }

    #[test]
    fn new_catalog_objects_respect_multi_tile_footprints() {
        let mut office = Office::new("Test".into(), test_workspace()).unwrap();
        let layout = |items| Edit::Layout { rooms: None, items };
        let item = |x, y, kind: &str| Item {
            x,
            y,
            kind: kind.into(),
            text: None,
        };
        assert!(
            office
                .edit(layout(vec![
                    item(1, 2, "fridge"),
                    item(4, 2, "glass"),
                    item(6, 2, "rug")
                ]))
                .is_ok()
        );
        assert!(office.edit(layout(vec![item(9, 2, "workstation")])).is_ok());
        assert!(
            office
                .edit(layout(vec![item(14, 3, "executiveDesk")]))
                .is_ok()
        );
        assert!(office.edit(layout(vec![item(2, 3, "boardTable")])).is_ok());
        assert!(
            office
                .edit(layout(vec![item(3, 1, "conferenceScreen")]))
                .is_ok()
        );
        assert!(
            office
                .edit(layout(vec![
                    item(1, 2, "speaker"),
                    item(2, 2, "readingLamp"),
                    item(3, 2, "boardCarpet"),
                    item(4, 2, "executiveCarpet")
                ]))
                .is_ok()
        );
        assert!(
            office
                .edit(layout(vec![item(40, 3, "boardTable")]))
                .is_err()
        );
        assert!(
            office
                .edit(layout(vec![item(2, 3, "boardTable"), item(7, 3, "chair")]))
                .is_err()
        );
        assert!(
            office
                .edit(layout(vec![item(43, 15, "officeDesk")]))
                .is_err()
        );
        assert!(
            office
                .edit(layout(vec![
                    item(30, 15, "meetingTable"),
                    item(31, 15, "chair")
                ]))
                .is_err()
        );
    }

    #[test]
    fn signs_keep_custom_text_and_reject_invalid_text() {
        let mut office = Office::new("Test".into(), test_workspace()).unwrap();
        let sign = |text: Option<&str>| Item {
            x: 5,
            y: 7,
            kind: "sign".into(),
            text: text.map(str::to_owned),
        };
        assert!(
            office
                .edit(Edit::Layout {
                    rooms: None,
                    items: vec![sign(None)]
                })
                .is_err()
        );
        assert!(
            office
                .edit(Edit::Layout {
                    rooms: None,
                    items: vec![sign(Some(" "))]
                })
                .is_err()
        );
        assert!(
            office
                .edit(Edit::Layout {
                    rooms: None,
                    items: vec![sign(Some("a".repeat(33).as_str()))]
                })
                .is_err()
        );
        office
            .edit(Edit::Layout {
                rooms: None,
                items: vec![sign(Some("My studio"))],
            })
            .unwrap();
        assert_eq!(office.items[0].text.as_deref(), Some("My studio"));
        let encoded = serde_json::to_string(&office.items).unwrap();
        let decoded: Vec<Item> = serde_json::from_str(&encoded).unwrap();
        assert_eq!(decoded[0].text.as_deref(), Some("My studio"));
    }

    #[test]
    fn room_tasks_share_only_opted_in_results_and_follow_the_group_order() {
        let mut office = Office::new("Test".into(), test_workspace()).unwrap();
        let room = Room {
            id: "studio".into(),
            name: "Studio".into(),
            x: 2,
            y: 3,
            width: 4,
            height: 5,
        };
        let mut overlap = room.clone();
        overlap.id = "overlap".into();
        assert!(
            office
                .edit(Edit::Layout {
                    items: vec![],
                    rooms: Some(vec![room.clone(), overlap])
                })
                .is_err()
        );
        assert_eq!(office.rooms.len(), 9);
        office
            .edit(Edit::Layout {
                items: vec![],
                rooms: Some(vec![room.clone()]),
            })
            .unwrap();
        let participants: Vec<_> = office
            .agents
            .iter_mut()
            .take(2)
            .map(|agent| {
                agent.room = Some(room.id.clone());
                agent.id.clone()
            })
            .collect();

        office
            .edit(Edit::Assign {
                agent: participants[0].clone(),
                prompt: "Privada".into(),
                parent: None,
                manual: true,
                room: None,
            })
            .unwrap();
        office.tasks[0].status = Status::Done;
        office.tasks[0].result = "resultado privado".into();
        let group = || Edit::AssignRoom {
            room: room.id.clone(),
            participants: participants.clone(),
            prompt: "Informe".into(),
        };
        office.edit(group()).unwrap();
        assert_eq!(office.next_job().unwrap().1.id, participants[0]);
        office.tasks[1].status = Status::Done;
        office.tasks[1].result = "entrega de grupo".into();
        let (_, agent, prompt) = office.next_job().unwrap();
        assert_eq!(agent.id, participants[1]);
        assert!(prompt.contains("entrega de grupo"));
        assert!(!prompt.contains("resultado privado"));

        office.edit(group()).unwrap();
        assert!(
            office
                .edit(Edit::Layout {
                    items: vec![],
                    rooms: Some(vec![])
                })
                .is_err()
        );
        office.tasks[2].status = Status::Done;
        office.tasks[3].status = Status::Failed;
        office.cancel_blocked_room_tasks();
        assert_eq!(office.tasks[4].status, Status::Cancelled);
        office
            .edit(Edit::Layout {
                items: vec![],
                rooms: Some(vec![]),
            })
            .unwrap();
        assert!(office.agents.iter().all(|agent| agent.room.is_none()));
    }

    #[test]
    fn only_ready_work_runs() {
        let mut o = Office::new("Test".into(), test_workspace()).unwrap();
        o.agents[1].auto = true;
        assert!(o.next_job().is_none());
        o.edit(Edit::Assign {
            agent: o.agents[0].id.clone(),
            parent: None,
            prompt: "informe".into(),
            manual: false,
            room: None,
        })
        .unwrap();
        o.edit(Edit::Assign {
            agent: o.agents[1].id.clone(),
            parent: Some(o.tasks[0].id.clone()),
            prompt: "revisa".into(),
            manual: false,
            room: None,
        })
        .unwrap();
        assert!(o.next_job().is_none());
        o.edit(Edit::Start {
            id: o.tasks[0].id.clone(),
        })
        .unwrap();
        assert_eq!(o.next_job().unwrap().2, "informe");
        o.tasks[0].status = Status::Done;
        o.tasks[0].result = "entrega".into();
        assert!(o.next_job().unwrap().2.ends_with("entrega"));
        o.paused = true;
        assert!(o.next_job().is_none());
    }
}
