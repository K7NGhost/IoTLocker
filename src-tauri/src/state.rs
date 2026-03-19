use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};

use anyhow::Context;
use tauri::Manager;
use uuid::Uuid;

use crate::models::PersistedData;

pub struct AppState {
    pub data_path: PathBuf,
    pub attachments_dir: PathBuf,
    pub incoming_dir: PathBuf,
    data: Mutex<PersistedData>,
}

impl AppState {
    pub fn initialize(app: &tauri::AppHandle) -> anyhow::Result<Self> {
        let data_root = app
            .path()
            .app_data_dir()
            .context("Unable to resolve app data directory")?
            .join("iotlocker");
        fs::create_dir_all(&data_root).context("Unable to create data directory")?;

        let attachments_dir = data_root.join("attachments");
        let incoming_dir = attachments_dir.join("incoming");
        fs::create_dir_all(&incoming_dir).context("Unable to create attachments directories")?;

        let data_path = data_root.join("data.json");
        let data = if data_path.exists() {
            let bytes = fs::read(&data_path).context("Unable to read data file")?;
            serde_json::from_slice(&bytes).context("Invalid data file")?
        } else {
            let seed = PersistedData::seed();
            let serialized =
                serde_json::to_vec_pretty(&seed).context("Unable to serialize seed data")?;
            fs::write(&data_path, serialized).context("Unable to write seed data")?;
            seed
        };

        Ok(Self {
            data_path,
            attachments_dir,
            incoming_dir,
            data: Mutex::new(data),
        })
    }

    fn persist_locked(&self, data: &PersistedData) -> Result<(), String> {
        let serialized = serde_json::to_vec_pretty(data).map_err(|err| err.to_string())?;
        fs::write(&self.data_path, serialized).map_err(|err| err.to_string())
    }

    fn lock(&self) -> Result<MutexGuard<'_, PersistedData>, String> {
        self.data
            .lock()
            .map_err(|_| "App state is poisoned".to_string())
    }

    pub fn read<F, R>(&self, reader: F) -> Result<R, String>
    where
        F: FnOnce(&PersistedData) -> R,
    {
        let guard = self.lock()?;
        Ok(reader(&guard))
    }

    pub fn write<F, R>(&self, writer: F) -> Result<R, String>
    where
        F: FnOnce(&mut PersistedData) -> Result<R, String>,
    {
        let mut guard = self.lock()?;
        let result = writer(&mut guard)?;
        self.persist_locked(&guard)?;
        Ok(result)
    }

    pub fn stage_attachment(&self, source: &Path) -> Result<String, String> {
        let file_name = source
            .file_name()
            .map(|v| v.to_string_lossy().to_string())
            .filter(|v| !v.trim().is_empty())
            .unwrap_or_else(|| Uuid::new_v4().to_string());
        fs::create_dir_all(&self.incoming_dir).map_err(|err| err.to_string())?;
        let dest = self
            .incoming_dir
            .join(format!("{}_{}", Uuid::new_v4(), sanitize(&file_name)));
        fs::copy(source, &dest).map_err(|err| err.to_string())?;
        Ok(path_to_string(&dest))
    }

    pub fn finalize_attachment(
        &self,
        staged_path: &str,
        device_id: &str,
        preferred_name: &str,
    ) -> Result<String, String> {
        if staged_path.trim().is_empty() {
            return Err("Missing file path".into());
        }

        let current = PathBuf::from(staged_path);
        if !current.exists() {
            return Ok(staged_path.to_string());
        }

        if !current.starts_with(&self.attachments_dir) {
            let target = self.copy_into_device(&current, device_id, preferred_name)?;
            return Ok(target);
        }

        if current.starts_with(&self.incoming_dir) {
            let dest_dir = self.attachments_dir.join(device_id);
            fs::create_dir_all(&dest_dir).map_err(|err| err.to_string())?;
            let dest = dest_dir.join(sanitize(preferred_name));
            if let Err(err) = fs::rename(&current, &dest) {
                // Fall back to copy if rename across volumes fails.
                fs::copy(&current, &dest).map_err(|copy_err| copy_err.to_string())?;
                fs::remove_file(&current).map_err(|remove_err| remove_err.to_string())?;
                if cfg!(debug_assertions) {
                    eprintln!("[attachments] rename failed: {err}; copied instead");
                }
            }
            return Ok(path_to_string(&dest));
        }

        Ok(staged_path.to_string())
    }

    fn copy_into_device(
        &self,
        source: &Path,
        device_id: &str,
        preferred_name: &str,
    ) -> Result<String, String> {
        let dest_dir = self.attachments_dir.join(device_id);
        fs::create_dir_all(&dest_dir).map_err(|err| err.to_string())?;
        let dest = dest_dir.join(sanitize(preferred_name));
        fs::copy(source, &dest).map_err(|err| err.to_string())?;
        Ok(path_to_string(&dest))
    }

    pub fn remove_device_attachments(&self, device_id: &str) -> Result<(), String> {
        let dir = self.attachments_dir.join(device_id);
        if dir.exists() {
            fs::remove_dir_all(dir).map_err(|err| err.to_string())?;
        }
        Ok(())
    }
}

pub fn path_to_string(path: &Path) -> String {
    path.to_string_lossy().replace('\\', "/")
}

fn sanitize(input: &str) -> String {
    let cleaned = sanitize_filename::sanitize(input);
    if cleaned.trim().is_empty() {
        format!("file-{}", Uuid::new_v4().simple())
    } else {
        cleaned
    }
}
