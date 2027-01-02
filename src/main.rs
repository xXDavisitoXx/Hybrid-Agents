#![forbid(unsafe_code)]
mod office;
mod providers;
mod security;
mod store;
mod workspace;

use axum::{
    Json, Router,
    extract::{ConnectInfo, DefaultBodyLimit, Path, Query, State},
    http::{HeaderMap, StatusCode, header},
    response::{IntoResponse, Response},
    routing::{get, post},
};
use office::{Edit, valid};
use providers::{Connection, Engines, Provider};
use rand::{RngCore, rngs::OsRng};
use serde::Deserialize;
use serde_json::{Value, json};
use std::{
    net::SocketAddr,
    sync::{Arc, Mutex},
    time::Duration,
};
use store::{Configuration, Store, User};
use tokio::sync::{Notify, Semaphore, watch};

#[derive(Debug)]
struct Error(StatusCode, &'static str);
type Result<T> = std::result::Result<T, Error>;
impl Error {
    fn bad(msg: &'static str) -> Self {
        Self(StatusCode::BAD_REQUEST, msg)
    }
    fn internal() -> Self {
        Self(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Error interno de almacenamiento",
        )
    }
    fn denied() -> Self {
        Self(StatusCode::FORBIDDEN, "Acceso denegado")
    }
    fn auth() -> Self {
        Self(
            StatusCode::UNAUTHORIZED,
            "Revisa tus credenciales o vuelve a iniciar sesión",
        )
    }
}
impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(self.1)
    }
}
impl std::error::Error for Error {}
impl From<rusqlite::Error> for Error {
    fn from(e: rusqlite::Error) -> Self {
        eprintln!("SQLite: {e}");
        Self::internal()
    }
}
impl From<serde_json::Error> for Error {
    fn from(_: serde_json::Error) -> Self {
        Self::internal()
    }
}
impl IntoResponse for Error {
    fn into_response(self) -> Response {
        (self.0, Json(json!({"error":self.1}))).into_response()
    }
}

fn random() -> String {
    let mut bytes = [0; 32];
    OsRng.fill_bytes(&mut bytes);
    hex::encode(bytes)
}

#[derive(Clone)]
struct App {
    store: Arc<Mutex<Store>>,
    engines: Engines,
    listen: SocketAddr,
    changes: watch::Sender<u64>,
    work: Arc<Notify>,
    hashes: Arc<Semaphore>,
}
impl App {
    async fn db<T: Send + 'static>(
        &self,
        f: impl FnOnce(&mut Store) -> Result<T> + Send + 'static,
    ) -> Result<T> {
        let db = self.store.clone();
        tokio::task::spawn_blocking(move || {
            let mut store = db.lock().map_err(|_| Error::internal())?;
            f(&mut store)
        })
        .await
        .map_err(|_| Error::internal())?
    }
    async fn with_user<T: Send + 'static>(
        &self,
        h: &HeaderMap,
        f: impl FnOnce(&mut Store, User) -> Result<T> + Send + 'static,
    ) -> Result<T> {
        let token = security::token(h);
        self.db(move |store| f(store, store.auth(&token)?)).await
    }
    fn changed(&self) {
        self.changes.send_modify(|n| *n = n.wrapping_add(1));
    }
    async fn worker(self) {
        loop {
            self.work.notified().await;
            loop {
                let job = match self.db(Store::claim).await {
                    Ok(Some(j)) => j,
                    Ok(None) => break,
                    Err(e) => {
                        eprintln!("{e}");
                        break;
                    }
                };
                self.changed();
                let a = job.agent;
                let connection = self
                    .db({
                        let id = a.connection.clone();
                        let project = job.project;
                        move |s| s.job_connection(project, &id)
                    })
                    .await;
                let output = tokio::select! {
                    biased;
                    _=job.cancel=>continue,
                    out=async {
                        match connection {
                            Ok(c) => self.engines.run(&a,c.as_ref(),&job.prompt).await,
                            Err(e) => Err(e),
                        }
                    }=>out
                };
                if let Err(e) = self
                    .db(move |s| s.finish(job.project, job.id, output))
                    .await
                {
                    eprintln!("{e}");
                    break;
                }
                self.changed();
            }
        }
    }
}

async fn session(State(app): State<App>, h: HeaderMap) -> Result<Json<Value>> {
    let token = security::token(&h);
    let api = app.engines.api_host().map(str::to_owned);
    app.db(move |s| {
        let Ok(user) = s.auth(&token) else {
            return if s.setup.is_some() {
                Ok(Json(json!({"setup":true,"office_root":office::office_root()?})))
            } else {
                Ok(Json(json!({"setup":false})))
            };
        };
        let listen = if user.admin { Some(s.listen()?) } else { None };
        Ok(Json(
            json!({"user":user,"projects":s.projects(&user)?,"listen":listen,"api":api,"office_root":office::office_root()?}),
        ))
    })
    .await
}

#[derive(Deserialize)]
struct BrowseWorkspace {
    path: Option<String>,
}
async fn browse_workspaces(
    State(app): State<App>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    h: HeaderMap,
    Query(q): Query<BrowseWorkspace>,
) -> Result<Json<Value>> {
    let token = security::token(&h);
    app.db(move |s| {
        if s.auth(&token).is_err() && !(s.setup.is_some() && addr.ip().is_loopback()) {
            return Err(Error::auth());
        }
        workspace::browse(q.path.as_deref()).map(Json)
    })
    .await
}

#[derive(Deserialize)]
struct SetupBrowseWorkspace {
    path: Option<String>,
    code: String,
}

async fn browse_setup_workspaces(
    State(app): State<App>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    Json(q): Json<SetupBrowseWorkspace>,
) -> Result<Json<Value>> {
    app.db(move |s| {
        if !addr.ip().is_loopback() || s.setup.as_ref() != Some(&q.code) {
            return Err(Error::bad("Código de alta no válido"));
        }
        workspace::browse_setup(q.path.as_deref()).map(Json)
    })
    .await
}

#[derive(Deserialize)]
struct Wait {
    since: Option<u64>,
}

async fn project(
    State(app): State<App>,
    h: HeaderMap,
    Path(id): Path<i64>,
    Query(q): Query<Wait>,
) -> Result<Response> {
    let mut changes = app.changes.subscribe();
    let office = app.with_user(&h, move |s, u| s.access(&u, id)).await?;
    if q.since != Some(office.revision) {
        return Ok(Json(office).into_response());
    }
    drop(office);
    if tokio::time::timeout(Duration::from_secs(30), changes.changed())
        .await
        .is_err()
    {
        return Ok(StatusCode::NO_CONTENT.into_response());
    }
    let office = app.with_user(&h, move |s, u| s.access(&u, id)).await?;
    if q.since == Some(office.revision) {
        return Ok(StatusCode::NO_CONTENT.into_response());
    }
    Ok(Json(office).into_response())
}

#[derive(Deserialize)]
struct Change {
    revision: u64,
    #[serde(flatten)]
    edit: Edit,
}
async fn edit(
    State(app): State<App>,
    h: HeaderMap,
    Path(id): Path<i64>,
    Json(c): Json<Change>,
) -> Result<Json<Value>> {
    if let Edit::Save { agent } = &c.edit
        && agent.provider == Provider::Api
        && agent.connection.is_empty()
        && app.engines.api_host().is_none()
    {
        return Err(Error::bad("Configura HYBRID_API_URL primero"));
    }
    if let Edit::Save { agent } = &c.edit
        && !agent.connection.is_empty()
    {
        let id = agent.connection.clone();
        let kind = agent.provider;
        app.with_user(&h, move |s, u| {
            if s.connection(&u, &id)?.kind != kind {
                return Err(Error::bad("El tipo de conexión no coincide"));
            }
            Ok(())
        })
        .await?;
    }
    let office = app
        .with_user(&h, move |s, u| {
            let mut office = s.access(&u, id)?;
            if c.revision != office.revision {
                return Err(Error(
                    StatusCode::CONFLICT,
                    "El proyecto ha cambiado. Revisa e inténtalo otra vez.",
                ));
            }
            let updates_folders = matches!(
                &c.edit,
                Edit::Layout { rooms: Some(_), .. } | Edit::Workspace { .. }
            );
            office.edit(c.edit)?;
            if updates_folders {
                office.ensure_room_folders()?;
            }
            s.save(id, &mut office)?;
            Ok(office)
        })
        .await?;
    app.changed();
    app.work.notify_one();
    Ok(Json(json!(office)))
}

#[derive(Deserialize)]
struct NewProject {
    name: String,
}
async fn create(
    State(app): State<App>,
    h: HeaderMap,
    Json(data): Json<NewProject>,
) -> Result<Json<i64>> {
    app.with_user(&h, move |s, u| s.create(&u, data.name).map(Json))
        .await
}

async fn export_config(State(app): State<App>, h: HeaderMap) -> Result<Json<Configuration>> {
    app.with_user(&h, |s, u| s.export_config(&u).map(Json))
        .await
}

async fn import_config(
    State(app): State<App>,
    h: HeaderMap,
    Json(data): Json<Configuration>,
) -> Result<Json<Vec<(i64, String)>>> {
    app.with_user(&h, move |s, u| s.import_config(&u, data).map(Json))
        .await
}

#[derive(Deserialize)]
struct Network {
    listen: SocketAddr,
}
async fn network(
    State(app): State<App>,
    h: HeaderMap,
    Json(data): Json<Network>,
) -> Result<Json<bool>> {
    app.with_user(&h, move |s, u| {
        if !u.admin {
            return Err(Error::denied());
        }
        let addr = data.listen;
        if addr.ip().is_unspecified()
            || addr.ip().is_multicast()
            || addr.port() < 1024
            || addr.is_ipv6()
        {
            return Err(Error::bad(
                "Introduce una dirección IPv4 concreta y un puerto entre 1024 y 65535",
            ));
        }
        s.db.execute(
            "UPDATE settings SET listen=?1 WHERE id=1",
            [addr.to_string()],
        )?;
        Ok(Json(true))
    })
    .await
}

async fn models(
    State(app): State<App>,
    h: HeaderMap,
    Path(id): Path<String>,
) -> Result<Json<Vec<Value>>> {
    let c = app
        .with_user(&h, move |s, u| {
            if let Ok(p) = serde_json::from_value::<Provider>(json!(id)) {
                return Ok((p, None));
            }
            let c = s.connection(&u, &id)?;
            Ok((c.kind, Some(c)))
        })
        .await?;
    app.engines.models(c.0, c.1.as_ref()).await.map(Json)
}

async fn connections(State(app): State<App>, h: HeaderMap) -> Result<Json<Vec<Connection>>> {
    app.with_user(&h, |s, u| s.connections(&u).map(Json)).await
}
async fn save_connection(
    State(app): State<App>,
    h: HeaderMap,
    Json(c): Json<Connection>,
) -> Result<Json<Connection>> {
    app.with_user(&h, move |s, u| s.save_connection(&u, c).map(Json))
        .await
}
async fn remove_connection(
    State(app): State<App>,
    h: HeaderMap,
    Path(id): Path<String>,
) -> Result<StatusCode> {
    app.with_user(&h, move |s, u| s.remove_connection(&u, &id))
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

fn routes(app: App) -> Router {
    let mut router = Router::new()
        .route("/api/session", get(session).post(security::login))
        .route("/api/logout", post(security::logout))
        .route("/api/network", post(network))
        .route("/api/config", get(export_config).post(import_config))
        .route("/api/models/{provider}", get(models))
        .route("/api/connections", get(connections).post(save_connection))
        .route("/api/connections/{id}", post(remove_connection))
        .route("/api/projects", post(create))
        .route(
            "/api/workspaces",
            get(browse_workspaces).post(browse_setup_workspaces),
        )
        .route("/api/projects/{id}", get(project).post(edit));
    for (path, mime, body) in [
        (
            "/",
            "text/html; charset=utf-8",
            include_str!("../web/index.html"),
        ),
        ("/style.css", "text/css", include_str!("../web/style.css")),
        ("/app.js", "text/javascript", include_str!("../web/app.js")),
        (
            "/i18n.js",
            "text/javascript",
            include_str!("../web/i18n.js"),
        ),
        (
            "/office.js",
            "text/javascript",
            include_str!("../web/office.js"),
        ),
    ] {
        router = router.route(
            path,
            get(move || async move { ([(header::CONTENT_TYPE, mime)], body) }),
        );
    }
    router
        .layer(DefaultBodyLimit::max(1_048_576))
        .layer(axum::middleware::from_fn_with_state(
            app.clone(),
            security::guard,
        ))
        .with_state(app)
}

#[tokio::main(worker_threads = 2)]
async fn main() -> std::result::Result<(), Box<dyn std::error::Error>> {
    let dir = security::directory()?;
    office::configure_workspace_root(&dir)?;
    let lock = std::fs::File::create(dir.join("server.lock"))?;
    lock.try_lock()
        .map_err(|_| "Ya hay otra instancia usando este directorio")?;
    let store = Store::open(rusqlite::Connection::open(dir.join("office.sqlite"))?)?;
    if let Some(root) = store.configured_office_root()? {
        let path = std::path::PathBuf::from(root);
        if std::env::var_os("HYBRID_WORKSPACE_ROOT").is_none()
            || path.starts_with(office::workspace_root()?)
        {
            office::set_office_root(path);
        }
    }
    let workspace_root = office::office_root()?;
    let listen = if store.setup.is_some() || std::env::args().any(|a| a == "--localhost") {
        SocketAddr::from((
            [127, 0, 0, 1],
            std::env::var("HYBRID_LOCAL_PORT")
                .unwrap_or_else(|_| "8443".into())
                .parse::<u16>()?,
        ))
    } else {
        store.listen()?
    };
    let tls = security::tls(&dir, listen).await?;
    let server = axum_server::bind_rustls(listen, tls);
    if let Some(code) = &store.setup {
        println!("Código de alta inicial: {code}")
    }
    println!("Hybrid-Agents · https://{listen}");
    println!("Raíz de workspaces: {}", workspace_root.display());
    let app = App {
        store: Arc::new(Mutex::new(store)),
        engines: Engines::new()?,
        listen,
        changes: watch::channel(0).0,
        work: Arc::new(Notify::new()),
        hashes: Arc::new(Semaphore::new(2)),
    };
    tokio::spawn(app.clone().worker());
    server
        .serve(routes(app).into_make_service_with_connect_info::<SocketAddr>())
        .await?;
    Ok(())
}
