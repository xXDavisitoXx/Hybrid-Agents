use crate::{App, Error, Result, User, valid};
use argon2::{Argon2, PasswordHash, PasswordHasher, PasswordVerifier, password_hash::SaltString};
use axum::{
    Json,
    extract::{ConnectInfo, Request, State},
    http::{HeaderMap, Method, StatusCode, header},
    middleware::Next,
    response::{IntoResponse, Response},
};
use axum_server::tls_rustls::RustlsConfig;
use rand::rngs::OsRng;
use rusqlite::OptionalExtension;
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::{
    fs,
    net::SocketAddr,
    path::{Path, PathBuf},
    time::Instant,
};

pub fn directory() -> std::io::Result<PathBuf> {
    let dir = std::env::var_os("HYBRID_DATA")
        .map(PathBuf::from)
        .or_else(|| dirs::data_local_dir().map(|d| d.join("hybrid-agents")))
        .ok_or(std::io::Error::other("Configura HYBRID_DATA"))?;
    let mut builder = fs::DirBuilder::new();
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        builder.mode(0o700);
    }
    builder.recursive(true).create(&dir)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        if dir.metadata()?.permissions().mode() & 0o077 != 0 {
            return Err(std::io::Error::other(
                "Usa un directorio HYBRID_DATA privado (modo 700)",
            ));
        }
    }
    Ok(dir)
}
pub async fn tls(
    dir: &Path,
    addr: SocketAddr,
) -> std::result::Result<RustlsConfig, Box<dyn std::error::Error>> {
    let ip = addr.ip().to_string();
    let cert = dir.join(format!("{ip}.crt"));
    let key = dir.join(format!("{ip}.pem"));
    if !key.exists()
        || !cert.exists()
        || cert.metadata()?.modified()?.elapsed()?.as_secs() > 330 * 86400
    {
        let now = time::OffsetDateTime::now_utc();
        let mut names = vec!["localhost".to_string(), "127.0.0.1".into(), "::1".into()];
        if !names.contains(&ip) {
            names.push(ip)
        }
        let mut opts = rcgen::CertificateParams::new(names)?;
        opts.not_before = now - time::Duration::minutes(10);
        opts.not_after = now + time::Duration::days(365);
        let pair = rcgen::KeyPair::generate()?;
        let signed = opts.self_signed(&pair)?;
        fs::write(&key, pair.serialize_pem())?;
        fs::write(&cert, signed.pem())?;
    }
    use rustls::pki_types::{CertificateDer, pem::PemObject};
    let der = CertificateDer::from_pem_file(&cert)?;
    println!(
        "SHA-256 del certificado: {}",
        hex::encode(Sha256::digest(der.as_ref()))
    );
    Ok(RustlsConfig::from_pem_file(cert, key).await?)
}

pub async fn guard(State(app): State<App>, req: Request, next: Next) -> Result<Response> {
    let h = req.headers();
    let host = h
        .get(header::HOST)
        .and_then(|v| v.to_str().ok())
        .map(str::to_owned)
        .or_else(|| req.uri().authority().map(|a| a.to_string()))
        .ok_or(Error::denied())?;
    if !(host == app.listen.to_string()
        || app.listen.ip().is_loopback() && host == format!("localhost:{}", app.listen.port()))
    {
        return Err(Error::denied());
    }
    if req.method() == Method::POST
        && (h.get("x-hybrid").is_none_or(|v| v != "1")
            || h.get(header::ORIGIN)
                .is_none_or(|v| v != format!("https://{host}").as_str()))
    {
        return Err(Error::denied());
    }
    let mut res = next.run(req).await;
    for (name, value) in [
        ("cache-control", "no-store"),
        ("referrer-policy", "no-referrer"),
        ("x-content-type-options", "nosniff"),
        (
            "content-security-policy",
            "default-src 'self'; style-src 'self'; img-src 'self' data:; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'",
        ),
    ] {
        res.headers_mut()
            .insert(name, axum::http::HeaderValue::from_static(value));
    }
    Ok(res)
}

pub fn token(h: &HeaderMap) -> String {
    h.get_all(header::COOKIE)
        .iter()
        .filter_map(|v| v.to_str().ok())
        .flat_map(|s| s.split(';'))
        .find_map(|s| s.trim().strip_prefix("__Host-hybrid="))
        .unwrap_or_default()
        .into()
}
fn cookie(value: &str, age: u32) -> Response {
    (
        [(
            header::SET_COOKIE,
            format!(
                "__Host-hybrid={value}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age={age}"
            ),
        )],
        Json(true),
    )
        .into_response()
}
pub async fn logout(State(app): State<App>, h: HeaderMap) -> Result<Response> {
    app.db(move |s| {
        s.logout(&token(&h));
        Ok(())
    })
    .await?;
    Ok(cookie("", 0))
}

#[derive(Deserialize)]
pub struct Credentials {
    name: String,
    password: String,
    #[serde(default)]
    workspace: String,
    #[serde(default)]
    office_name: String,
    #[serde(default)]
    code: String,
    #[serde(default)]
    create: bool,
}

pub async fn login(
    State(app): State<App>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    h: HeaderMap,
    Json(data): Json<Credentials>,
) -> Result<Response> {
    let Credentials {
        name,
        password,
        workspace,
        office_name,
        code,
        create,
    } = data;
    if !valid(&name, 40) || password.len() > 512 || password.chars().count() < 12 {
        return Err(Error::bad(
            "Usuario de hasta 40 bytes y contraseña de 12 caracteres como mínimo",
        ));
    }
    let limit = Error(
        StatusCode::TOO_MANY_REQUESTS,
        "Demasiados intentos. Espera un minuto.",
    );
    let permit = app
        .hashes
        .clone()
        .try_acquire_owned()
        .map_err(|_| Error::bad("Servidor ocupado"))?;
    let username = name.clone();
    let key = token(&h);
    let initial = !code.is_empty();
    let (stored, admin) = app
        .db(move |s| {
            s.attempts
                .retain(|_, (start, _)| start.elapsed().as_secs() < 60);
            let (_, count) = s.attempts.entry(addr.ip()).or_insert((Instant::now(), 0));
            *count += 1;
            if *count > 10 {
                return Err(limit);
            }
            if initial {
                if !addr.ip().is_loopback() || s.setup.as_ref() != Some(&code) {
                    return Err(Error::bad("Código de alta no válido"));
                }
                return Ok((None, true));
            }
            if create {
                if !s.auth(&key)?.admin {
                    return Err(Error::denied());
                }
                return Ok((None, false));
            }
            s.db.query_row(
                "SELECT hash,admin FROM users WHERE name=?1",
                [username],
                |r| Ok((Some(r.get::<_, String>(0)?), r.get::<_, bool>(1)?)),
            )
            .optional()?
            .ok_or(Error::auth())
        })
        .await?;
    let hash = tokio::task::spawn_blocking(move || {
        let _permit = permit;
        let argon = Argon2::default();
        if let Some(stored) = stored {
            let parsed = PasswordHash::new(&stored).map_err(|_| Error::internal())?;
            argon
                .verify_password(password.as_bytes(), &parsed)
                .map_err(|_| Error::auth())?;
            Ok::<_, Error>(None)
        } else {
            let salt = SaltString::generate(&mut OsRng);
            Ok(Some(
                argon
                    .hash_password(password.as_bytes(), &salt)
                    .map_err(|_| Error::internal())?
                    .to_string(),
            ))
        }
    })
    .await
    .map_err(|_| Error::internal())??;
    let session = app
        .db(move |s| {
            let user = User { name, admin };
            if let Some(hash) = hash {
                if initial && s.setup.is_none() {
                    return Err(Error::denied());
                }
                if let Some(root) = s.create_user(&user, hash, office_name, workspace)? {
                    crate::office::set_office_root(root);
                }
                if create {
                    return Ok(None);
                }
            }
            Ok(Some(s.session(user)))
        })
        .await?;
    Ok(match session {
        Some(id) => cookie(&id, 43200),
        None => Json(true).into_response(),
    })
}
