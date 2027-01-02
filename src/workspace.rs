use crate::{
    Error, Result,
    office::{office_root, setup_workspace_path, workspace_path, workspace_root},
};
use serde_json::{Value, json};
use std::{
    fs,
    io::{Read, Write},
    path::{Component, Path, PathBuf},
};

const MAX_FILE_BYTES: u64 = 32 * 1024;
const MAX_ENTRIES: usize = 100;

pub struct Workspace {
    root: PathBuf,
}

pub fn browse(path: Option<&str>) -> Result<Value> {
    let default = office_root()?;
    let current = workspace_path(
        path.filter(|p| !p.is_empty()).unwrap_or(
            default
                .to_str()
                .ok_or(Error::bad("Ruta de workspace inválida"))?,
        ),
    )?;
    let root = if Path::new(&current).starts_with(&default) {
        default
    } else {
        workspace_root()?
    };
    list_folders(&current, &root, workspace_path)
}

pub fn browse_setup(path: Option<&str>) -> Result<Value> {
    if std::env::var_os("HYBRID_WORKSPACE_ROOT").is_some() {
        return browse(path);
    }
    let default = workspace_root()?;
    let current = setup_workspace_path(
        path.filter(|p| !p.is_empty()).unwrap_or(
            default
                .to_str()
                .ok_or(Error::bad("Ruta de workspace inválida"))?,
        ),
    )?;
    let root = Path::new(&current)
        .ancestors()
        .last()
        .ok_or(Error::internal())?;
    list_folders(&current, root, setup_workspace_path)
}

fn list_folders(current: &str, root: &Path, validate: fn(&str) -> Result<String>) -> Result<Value> {
    let root_text = root
        .to_str()
        .ok_or(Error::bad("Ruta de workspace inválida"))?;
    let mut folders = Vec::new();
    for entry in fs::read_dir(current).map_err(|_| Error::bad("No se puede listar la carpeta"))? {
        let entry = entry.map_err(|_| Error::bad("No se puede listar la carpeta"))?;
        let kind = entry
            .file_type()
            .map_err(|_| Error::bad("No se puede leer la carpeta"))?;
        if !kind.is_dir() || kind.is_symlink() {
            continue;
        }
        let name = entry.file_name().to_string_lossy().to_string();
        if let Ok(folder) = validate(&entry.path().to_string_lossy()) {
            folders.push(json!({"name":name,"path":folder}));
        }
        if folders.len() >= 200 {
            break;
        }
    }
    folders.sort_by(|a, b| a["name"].as_str().cmp(&b["name"].as_str()));
    let parent = Path::new(&current)
        .parent()
        .filter(|p| p.starts_with(&root))
        .and_then(Path::to_str)
        .unwrap_or(current);
    Ok(json!({"path":current,"root":root_text,"parent":parent,"folders":folders}))
}

impl Workspace {
    pub fn open(path: &str) -> Result<Self> {
        let root = PathBuf::from(workspace_path(path)?);
        Ok(Self { root })
    }

    fn relative(path: &str) -> Result<&Path> {
        let path = Path::new(path);
        if path.as_os_str().is_empty()
            || path
                .components()
                .any(|c| !matches!(c, Component::Normal(_)))
        {
            return Err(Error::bad("Usa una ruta relativa dentro del workspace"));
        }
        Ok(path)
    }

    fn existing(&self, path: &str) -> Result<PathBuf> {
        let relative = Self::relative(path)?;
        let mut current = self.root.clone();
        for component in relative.components() {
            current.push(component);
            if fs::symlink_metadata(&current)
                .map_err(|_| Error::bad("El archivo no existe"))?
                .file_type()
                .is_symlink()
            {
                return Err(Error::bad(
                    "No se permiten enlaces simbólicos en el workspace",
                ));
            }
        }
        let canonical =
            fs::canonicalize(current).map_err(|_| Error::bad("El archivo no es accesible"))?;
        if !canonical.starts_with(&self.root) {
            return Err(Error::bad("La ruta sale del workspace"));
        }
        Ok(canonical)
    }

    pub fn list(&self, directory: &str) -> Result<Value> {
        let dir = if directory.is_empty() {
            self.root.clone()
        } else {
            self.existing(directory)?
        };
        if !dir.is_dir() {
            return Err(Error::bad("La ruta no es una carpeta"));
        }
        let mut entries = Vec::new();
        for entry in fs::read_dir(dir).map_err(|_| Error::bad("No se puede listar la carpeta"))? {
            let entry = entry.map_err(|_| Error::bad("No se puede listar la carpeta"))?;
            let kind = entry
                .file_type()
                .map_err(|_| Error::bad("No se puede leer el tipo de archivo"))?;
            if kind.is_symlink() {
                continue;
            }
            entries.push(
                json!({"name":entry.file_name().to_string_lossy(),"directory":kind.is_dir()}),
            );
            if entries.len() >= MAX_ENTRIES {
                break;
            }
        }
        Ok(json!(entries))
    }

    pub fn read(&self, path: &str) -> Result<String> {
        let path = self.existing(path)?;
        let file = fs::File::open(&path).map_err(|_| Error::bad("No se puede leer el archivo"))?;
        let metadata = file
            .metadata()
            .map_err(|_| Error::bad("No se puede leer el archivo"))?;
        if !metadata.is_file() || metadata.len() > MAX_FILE_BYTES {
            return Err(Error::bad(
                "Solo se pueden leer archivos de texto de hasta 32 KB",
            ));
        }
        let mut content = String::new();
        file.take(MAX_FILE_BYTES + 1)
            .read_to_string(&mut content)
            .map_err(|_| Error::bad("El archivo no es texto UTF-8 legible"))?;
        if content.len() as u64 > MAX_FILE_BYTES {
            return Err(Error::bad("El archivo supera el límite de 32 KB"));
        }
        Ok(content)
    }

    pub fn write(&self, path: &str, content: &str) -> Result<()> {
        if content.len() as u64 > MAX_FILE_BYTES {
            return Err(Error::bad("El archivo supera el límite de 32 KB"));
        }
        let relative = Self::relative(path)?;
        let parent = relative.parent().filter(|p| !p.as_os_str().is_empty());
        let directory = if let Some(parent) = parent {
            self.existing(parent.to_str().ok_or(Error::bad("Ruta inválida"))?)?
        } else {
            self.root.clone()
        };
        if !directory.is_dir() {
            return Err(Error::bad("La carpeta de destino no existe"));
        }
        let target = directory.join(relative.file_name().ok_or(Error::bad("Ruta inválida"))?);
        let old_permissions = match fs::symlink_metadata(&target) {
            Ok(metadata) if metadata.file_type().is_symlink() || !metadata.is_file() => {
                return Err(Error::bad("El destino debe ser un archivo de texto normal"));
            }
            Ok(metadata) => Some(metadata.permissions()),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => None,
            Err(_) => return Err(Error::bad("No se puede comprobar el archivo de destino")),
        };
        let temporary = directory.join(format!(".hybrid-{}.tmp", crate::random()));
        let result = (|| -> Result<()> {
            let mut file = fs::OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(&temporary)
                .map_err(|_| Error::bad("No se puede crear el archivo temporal"))?;
            file.write_all(content.as_bytes())
                .map_err(|_| Error::bad("No se puede escribir el archivo"))?;
            if let Some(permissions) = old_permissions {
                file.set_permissions(permissions)
                    .map_err(|_| Error::bad("No se pueden conservar los permisos del archivo"))?;
            }
            file.sync_all()
                .map_err(|_| Error::bad("No se puede guardar el archivo"))?;
            drop(file);
            #[cfg(windows)]
            if target.exists() {
                fs::copy(&temporary, &target)
                    .map_err(|_| Error::bad("No se puede reemplazar el archivo"))?;
                return Ok(());
            }
            fs::rename(&temporary, &target)
                .map_err(|_| Error::bad("No se puede reemplazar el archivo"))?;
            Ok(())
        })();
        let _ = fs::remove_file(temporary);
        result
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_only_small_relative_text_files() {
        let dir = std::env::current_dir()
            .unwrap()
            .join(format!(".hybrid-workspace-{}", crate::random()));
        fs::create_dir(&dir).unwrap();
        fs::write(dir.join("note.txt"), "hola").unwrap();
        let workspace = Workspace::open(dir.to_str().unwrap()).unwrap();
        assert_eq!(workspace.read("note.txt").unwrap(), "hola");
        assert!(workspace.read("../note.txt").is_err());
        assert!(workspace.read("/etc/passwd").is_err());
        assert!(workspace.list("").unwrap().as_array().unwrap().len() == 1);
        workspace.write("note.txt", "adiós").unwrap();
        assert_eq!(workspace.read("note.txt").unwrap(), "adiós");
        workspace.write("new.txt", "nuevo").unwrap();
        assert_eq!(workspace.read("new.txt").unwrap(), "nuevo");
        assert!(workspace.write("../outside.txt", "no").is_err());
        assert!(workspace.write("note.txt", &"x".repeat(32769)).is_err());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn browser_lists_only_folders_within_root() {
        let dir = std::env::current_dir()
            .unwrap()
            .join(format!(".hybrid-workspace-{}", crate::random()));
        fs::create_dir(&dir).unwrap();
        fs::create_dir(dir.join("child")).unwrap();
        fs::write(dir.join("note.txt"), "hola").unwrap();
        let listing = browse(Some(dir.to_str().unwrap())).unwrap();
        assert_eq!(listing["folders"].as_array().unwrap().len(), 1);
        assert_eq!(listing["folders"][0]["name"], "child");
        assert!(browse(Some("/etc")).is_err());
        fs::remove_dir_all(dir).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn refuses_symlinks_for_reading_and_writing() {
        use std::os::unix::fs::symlink;
        let dir = std::env::current_dir()
            .unwrap()
            .join(format!(".hybrid-workspace-{}", crate::random()));
        fs::create_dir(&dir).unwrap();
        fs::write(dir.join("note.txt"), "hola").unwrap();
        symlink("note.txt", dir.join("link.txt")).unwrap();
        let workspace = Workspace::open(dir.to_str().unwrap()).unwrap();
        assert!(workspace.read("link.txt").is_err());
        assert!(workspace.write("link.txt", "no").is_err());
        fs::remove_dir_all(dir).unwrap();
    }
}
