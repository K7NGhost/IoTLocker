mod models;
mod state;

mod commands {
    use super::*;

    #[tauri::command]
    pub async fn bridge_send(
        app: AppHandle,
        state: State<'_, AppState>,
        kind: String,
        payload: Option<Value>,
    ) -> Result<(), String> {
        super::handle_bridge_command_impl(app, state, kind, payload).await
    }

    #[tauri::command]
    pub async fn finalize_attachments(
        state: State<'_, AppState>,
        payload: FinalizeAttachmentsPayload,
    ) -> Result<Vec<FinalizeFileOutput>, String> {
        let device_id = payload.device_id.trim();
        if device_id.is_empty() {
            return Err("Missing device id".into());
        }

        let mut results = Vec::new();
        for file in payload.files {
            let original = file.file_path.clone();
            let finalized =
                state.finalize_attachment(&file.file_path, device_id, &file.file_name)?;
            results.push(FinalizeFileOutput {
                file_name: file.file_name,
                original_path: original,
                file_path: finalized,
            });
        }
        Ok(results)
    }

    #[tauri::command]
    pub async fn remove_device_attachments_cmd(
        state: State<'_, AppState>,
        device_id: String,
    ) -> Result<(), String> {
        let id = device_id.trim();
        if id.is_empty() {
            return Ok(());
        }
        state.remove_device_attachments(id)
    }
}

use std::collections::HashSet;
use std::fs;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};

use base64::engine::general_purpose::STANDARD as BASE64_ENGINE;
use base64::Engine;
use chrono::Utc;
use mime_guess::MimeGuess;
use models::*;
#[cfg(not(target_os = "android"))]
use rfd::FileDialog;
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use state::{path_to_string, AppState};
use tauri::{AppHandle, Emitter, Manager, State};
#[cfg(not(target_os = "android"))]
use tauri::Theme;
use tauri_plugin_opener::OpenerExt;
use tauri_plugin_sql as sql_plugin;
use uuid::Uuid;
use zip::write::FileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

const PREVIEW_SIZE_LIMIT: usize = 2 * 1024 * 1024;
const BUNDLE_JSON_NAME: &str = "data.json";
const BUNDLE_ATTACHMENTS_PREFIX: &str = "attachments/";

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct FinalizeAttachmentsPayload {
    device_id: String,
    files: Vec<FinalizeFileInput>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct FinalizeFileInput {
    file_name: String,
    file_path: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct FinalizeFileOutput {
    file_name: String,
    original_path: String,
    file_path: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ExportBundle {
    devices: Vec<DeviceRecord>,
    collections: Vec<CollectionRecord>,
}

fn is_zip_path(path: &Path) -> bool {
    path.extension()
        .and_then(|ext| ext.to_str())
        .map(|ext| ext.eq_ignore_ascii_case("zip"))
        .unwrap_or(false)
}

fn looks_like_zip(path: &Path) -> Result<bool, String> {
    if is_zip_path(path) {
        return Ok(true);
    }
    let mut file = fs::File::open(path).map_err(|err| err.to_string())?;
    let mut sig = [0u8; 4];
    let n = file.read(&mut sig).map_err(|err| err.to_string())?;
    Ok(n >= 2 && &sig[0..2] == b"PK")
}

fn collect_bundle_attachments(
    devices: &mut [DeviceRecord],
    attachments_dir: &Path,
) -> Vec<(PathBuf, String)> {
    let mut attachments = Vec::new();
    for device in devices.iter_mut() {
        for file in device.files.iter_mut() {
            let raw = file.file_path.trim();
            if raw.is_empty() {
                continue;
            }
            let path = PathBuf::from(raw);
            if let Ok(rel) = path.strip_prefix(attachments_dir) {
                if !path.exists() {
                    continue;
                }
                let rel_str = path_to_string(rel);
                let rel_str = rel_str.trim_start_matches('/');
                let zip_path = format!("{BUNDLE_ATTACHMENTS_PREFIX}{rel_str}");
                file.file_path = zip_path.clone();
                attachments.push((path, zip_path));
            }
        }
    }
    attachments
}

fn write_bundle_zip(
    path: &Path,
    bundle: &ExportBundle,
    attachments: &[(PathBuf, String)],
) -> Result<(), String> {
    let file = fs::File::create(path).map_err(|err| err.to_string())?;
    let mut zip = ZipWriter::new(file);
    let options = FileOptions::default().compression_method(CompressionMethod::Deflated);

    zip.start_file(BUNDLE_JSON_NAME, options)
        .map_err(|err| err.to_string())?;
    let bytes = serde_json::to_vec_pretty(bundle).map_err(|err| err.to_string())?;
    zip.write_all(&bytes).map_err(|err| err.to_string())?;

    let mut seen = HashSet::new();
    for (source, zip_path) in attachments {
        if !seen.insert(zip_path.clone()) {
            continue;
        }
        let mut file = match fs::File::open(source) {
            Ok(file) => file,
            Err(_) => continue,
        };
        zip.start_file(zip_path, options)
            .map_err(|err| err.to_string())?;
        std::io::copy(&mut file, &mut zip).map_err(|err| err.to_string())?;
    }

    zip.finish().map_err(|err| err.to_string())?;
    Ok(())
}

fn rewrite_imported_file_paths(imported: &mut PersistedData, attachments_dir: &Path) {
    for device in imported.devices.iter_mut() {
        for file in device.files.iter_mut() {
            let raw = file.file_path.trim();
            if let Some(rel) = raw.strip_prefix(BUNDLE_ATTACHMENTS_PREFIX) {
                let dest = attachments_dir.join(rel);
                file.file_path = path_to_string(&dest);
            }
        }
    }
}

fn import_bundle_zip(path: &Path, state: &AppState) -> Result<PersistedData, String> {
    let file = fs::File::open(path).map_err(|err| err.to_string())?;
    let mut zip = ZipArchive::new(file).map_err(|err| err.to_string())?;

    let data_bytes = {
        let mut data_file = zip
            .by_name(BUNDLE_JSON_NAME)
            .map_err(|err| err.to_string())?;
        let mut data_bytes = Vec::new();
        data_file
            .read_to_end(&mut data_bytes)
            .map_err(|err| err.to_string())?;
        data_bytes
    };
    let mut imported: PersistedData =
        serde_json::from_slice(&data_bytes).map_err(|err| err.to_string())?;

    for i in 0..zip.len() {
        let mut entry = zip.by_index(i).map_err(|err| err.to_string())?;
        let name = entry.name().to_string();
        if !name.starts_with(BUNDLE_ATTACHMENTS_PREFIX) || name.ends_with('/') {
            continue;
        }
        let rel = name.trim_start_matches(BUNDLE_ATTACHMENTS_PREFIX);
        if rel.is_empty() {
            continue;
        }
        let dest = state.attachments_dir.join(rel);
        if let Some(parent) = dest.parent() {
            fs::create_dir_all(parent).map_err(|err| err.to_string())?;
        }
        let mut out = fs::File::create(&dest).map_err(|err| err.to_string())?;
        std::io::copy(&mut entry, &mut out).map_err(|err| err.to_string())?;
    }

    rewrite_imported_file_paths(&mut imported, &state.attachments_dir);
    Ok(imported)
}

async fn handle_bridge_command_impl(
    app: AppHandle,
    state: State<'_, AppState>,
    kind: String,
    payload: Option<Value>,
) -> Result<(), String> {
    match kind.as_str() {
        "request_devices" => emit_devices_update(&app, &state),
        "request_collections" => emit_collections_update(&app, &state),
        "request_device" => handle_request_device(&app, &state, payload),
        "add_device" => handle_add_device(&app, &state, payload),
        "update_device" => handle_update_device(&app, &state, payload),
        "delete_device" => handle_delete_device(&app, &state, payload),
        "set_markdown_notes" => handle_set_markdown_notes(&app, &state, payload),
        "set_favorite" => handle_set_favorite(&app, &state, payload),
        "add_relationship" => handle_add_relationship(&app, &state, payload),
        "pick_device_files" => handle_pick_device_files(&app, &state),
        "pick_device_folder" => handle_pick_device_folder(&app, &state),
        "request_file_preview" => handle_request_file_preview(&app, payload),
        "open_file" => handle_open_file(&app, payload),
        "open_url" => handle_open_url(&app, payload),
        "set_theme" => handle_set_theme(&app, payload),
        "get_data_path" => handle_get_data_path(&app, &state),
        "create_collection" => handle_create_collection(&app, &state, payload),
        "delete_collection" => handle_delete_collection(&app, &state, payload),
        "add_device_to_collection" => handle_add_device_to_collection(&app, &state, payload),
        "remove_device_from_collection" => {
            handle_remove_device_from_collection(&app, &state, payload)
        }
        "request_collection_members" => handle_request_collection_members(&app, &state, payload),
        "export_data" => handle_export_data(&app, &state, payload),
        "import_data" => handle_import_data(&app, &state, payload),
        other => Err(format!("Unknown bridge message: {other}")),
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_sql::Builder::new().build())
        .setup(|app| {
            let handle = app.handle();
            let state = AppState::initialize(&handle)?;
            app.manage(state);
            Ok(())
        })
        .plugin(sql_plugin::Builder::default().build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            commands::bridge_send,
            commands::finalize_attachments,
            commands::remove_device_attachments_cmd
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

fn now_iso() -> String {
    Utc::now().to_rfc3339()
}

fn parse_payload<T: DeserializeOwned>(payload: Option<Value>) -> Result<T, String> {
    payload
        .ok_or_else(|| "Missing payload".to_string())
        .and_then(|value| serde_json::from_value(value).map_err(|err| err.to_string()))
}

fn emit_devices_update(app: &AppHandle, state: &AppState) -> Result<(), String> {
    let summaries = state.read(|data| {
        data.devices
            .iter()
            .map(|device: &DeviceRecord| device.summary())
            .collect::<Vec<_>>()
    })?;
    app.emit("devices_update", summaries)
        .map_err(|err| err.to_string())
}

fn emit_collections_update(app: &AppHandle, state: &AppState) -> Result<(), String> {
    let payload = state.read(|data| {
        data.collections
            .iter()
            .map(|collection: &CollectionRecord| collection.to_payload())
            .collect::<Vec<_>>()
    })?;
    app.emit("collections_update", payload)
        .map_err(|err| err.to_string())
}

fn emit_collection_members(
    app: &AppHandle,
    collection_id: &str,
    device_ids: Vec<String>,
) -> Result<(), String> {
    #[derive(Serialize, Clone)]
    #[serde(rename_all = "camelCase")]
    struct MembersPayload {
        collection_id: String,
        device_ids: Vec<String>,
    }

    app.emit(
        "collection_members_update",
        MembersPayload {
            collection_id: collection_id.to_string(),
            device_ids,
        },
    )
    .map_err(|err| err.to_string())
}

fn emit_collection_updated(app: &AppHandle, record: &CollectionRecord) -> Result<(), String> {
    app.emit("collection_updated", record.to_payload())
        .map_err(|err| err.to_string())
}

fn adopt_files(
    state: &AppState,
    device_id: &str,
    inputs: &[DeviceFileInput],
) -> Result<Vec<DeviceFileRecord>, String> {
    let mut files = Vec::new();
    for input in inputs {
        let file_name = input.file_name.trim();
        if file_name.is_empty() {
            continue;
        }
        if let Some(path) = input.file_path.as_deref() {
            let stored_path = state.finalize_attachment(path, device_id, file_name)?;
            files.push(DeviceFileRecord {
                id: Uuid::new_v4().to_string(),
                file_name: file_name.to_string(),
                file_path: stored_path,
                file_type: input.file_type.clone(),
                folder_name: input.folder_name.clone(),
                is_datasheet: input.is_datasheet,
            });
        }
    }
    Ok(files)
}

fn normalize_tags(tags: &[String]) -> Vec<String> {
    let mut normalized = Vec::new();
    let mut seen = HashSet::new();
    for tag in tags {
        let trimmed = tag.trim();
        if trimmed.is_empty() {
            continue;
        }
        let lower = trimmed.to_lowercase();
        if seen.insert(lower) {
            normalized.push(trimmed.to_string());
        }
    }
    normalized
}

fn normalize_optional_text(value: &Option<String>) -> Option<String> {
    value
        .as_ref()
        .map(|text| text.trim())
        .filter(|text| !text.is_empty())
        .map(|text| text.to_string())
}

fn normalize_folder_names(names: &[String]) -> Vec<String> {
    let mut normalized = Vec::new();
    let mut seen = HashSet::new();
    for name in names {
        let trimmed = name.trim();
        if trimmed.is_empty() {
            continue;
        }
        let lower = trimmed.to_lowercase();
        if seen.insert(lower) {
            normalized.push(trimmed.to_string());
        }
    }
    normalized.sort();
    normalized
}

fn map_links(inputs: &[ExternalLinkInput]) -> Vec<ExternalLinkRecord> {
    inputs
        .iter()
        .filter_map(|link: &ExternalLinkInput| {
            let title = link.title.trim();
            let url = link.url.trim();
            if url.is_empty() {
                return None;
            }
            Some(ExternalLinkRecord {
                id: Uuid::new_v4().to_string(),
                title: if title.is_empty() {
                    "Link".into()
                } else {
                    title.to_string()
                },
                url: url.to_string(),
            })
        })
        .collect()
}

fn handle_request_device(
    app: &AppHandle,
    state: &AppState,
    payload: Option<Value>,
) -> Result<(), String> {
    let request: RequestDevicePayload = parse_payload(payload)?;
    if let Some(device) = state.read(|data| {
        data.devices
            .iter()
            .find(|device| device.id == request.id)
            .cloned()
    })? {
        app.emit("device_details", device)
            .map_err(|err| err.to_string())?
    }
    Ok(())
}

fn handle_add_device(
    app: &AppHandle,
    state: &AppState,
    payload: Option<Value>,
) -> Result<(), String> {
    let request: CreateDevicePayload = parse_payload(payload)?;
    let now = now_iso();
    let device_id = Uuid::new_v4().to_string();
    let files = adopt_files(state, &device_id, &request.files)?;
    let links = map_links(&request.external_links);

    let record = DeviceRecord {
        id: device_id.clone(),
        name: request.name.trim().to_string(),
        manufacturer: request.manufacturer.unwrap_or_default().trim().to_string(),
        model_number: normalize_optional_text(&request.model_number),
        tags: normalize_tags(&request.tags),
        is_favorite: request.is_favorite,
        has_datasheet: request.has_datasheet,
        description: normalize_optional_text(&request.description),
        files,
        folder_names: normalize_folder_names(&request.folder_names),
        external_links: links,
        markdown_notes: normalize_optional_text(&request.markdown_notes),
        related_devices: Vec::new(),
        extraction_method: normalize_optional_text(&request.extraction_method),
        created_at: now.clone(),
        updated_at: now.clone(),
    };

    let created = state.write(|data| {
        data.devices.push(record.clone());
        Ok(record)
    })?;

    emit_devices_update(app, state)?;
    app.emit("device_updated", created)
        .map_err(|err| err.to_string())
}

fn handle_update_device(
    app: &AppHandle,
    state: &AppState,
    payload: Option<Value>,
) -> Result<(), String> {
    let request: UpdateDevicePayload = parse_payload(payload)?;
    let files = adopt_files(state, &request.id, &request.files)?;
    let links = map_links(&request.external_links);
    let now = now_iso();

    let updated = state.write(|data| {
        if let Some(device) = data.devices.iter_mut().find(|d| d.id == request.id) {
            device.name = request.name.trim().to_string();
            device.manufacturer = request.manufacturer.unwrap_or_default().trim().to_string();
            device.model_number = normalize_optional_text(&request.model_number);
            device.tags = normalize_tags(&request.tags);
            device.is_favorite = request.is_favorite;
            device.has_datasheet = request.has_datasheet;
            device.description = normalize_optional_text(&request.description);
            device.files = files.clone();
            device.folder_names = normalize_folder_names(&request.folder_names);
            device.external_links = links.clone();
            if let Some(notes) = normalize_optional_text(&request.markdown_notes) {
                device.markdown_notes = Some(notes);
            }
            device.extraction_method = normalize_optional_text(&request.extraction_method);
            device.updated_at = now.clone();
            return Ok(device.clone());
        }
        Err(format!("Device {} not found", request.id))
    })?;

    emit_devices_update(app, state)?;
    app.emit("device_updated", updated)
        .map_err(|err| err.to_string())
}

fn handle_delete_device(
    app: &AppHandle,
    state: &AppState,
    payload: Option<Value>,
) -> Result<(), String> {
    let request: DeleteDevicePayload = parse_payload(payload)?;
    let removed = state.write(|data| {
        let len_before = data.devices.len();
        data.devices.retain(|device| device.id != request.id);
        if len_before == data.devices.len() {
            return Err(format!("Device {} not found", request.id));
        }

        for collection in &mut data.collections {
            let before = collection.device_ids.len();
            collection.device_ids.retain(|id| id != &request.id);
            if before != collection.device_ids.len() {
                collection.updated_at = now_iso();
            }
        }

        for device in &mut data.devices {
            let before = device.related_devices.len();
            device
                .related_devices
                .retain(|rel| rel.related_device_id != request.id);
            if before != device.related_devices.len() {
                device.updated_at = now_iso();
            }
        }

        Ok(())
    });

    if removed.is_err() {
        return Ok(());
    }

    state.remove_device_attachments(&request.id)?;
    emit_devices_update(app, state)?;
    emit_collections_update(app, state)
}

fn handle_set_markdown_notes(
    app: &AppHandle,
    state: &AppState,
    payload: Option<Value>,
) -> Result<(), String> {
    let request: SetMarkdownPayload = parse_payload(payload)?;
    let updated = state.write(|data| {
        if let Some(device) = data.devices.iter_mut().find(|d| d.id == request.id) {
            device.markdown_notes = normalize_optional_text(&request.markdown_notes);
            device.updated_at = now_iso();
            return Ok(device.clone());
        }
        Err(format!("Device {} not found", request.id))
    })?;

    app.emit("device_updated", updated)
        .map_err(|err| err.to_string())
}

fn handle_set_favorite(
    app: &AppHandle,
    state: &AppState,
    payload: Option<Value>,
) -> Result<(), String> {
    let request: SetFavoritePayload = parse_payload(payload)?;
    let updated = state.write(|data| {
        if let Some(device) = data.devices.iter_mut().find(|d| d.id == request.id) {
            device.is_favorite = request.is_favorite;
            device.updated_at = now_iso();
            return Ok(device.clone());
        }
        Err(format!("Device {} not found", request.id))
    })?;

    app.emit("device_updated", updated)
        .map_err(|err| err.to_string())
}

fn handle_add_relationship(
    app: &AppHandle,
    state: &AppState,
    payload: Option<Value>,
) -> Result<(), String> {
    let request: AddRelationshipPayload = parse_payload(payload)?;
    let updated = state.write(|data| {
        if let Some(device) = data
            .devices
            .iter_mut()
            .find(|d| d.id == request.parent_device_id)
        {
            let relationship = request
                .relationship
                .as_ref()
                .map(|r: &String| r.trim().to_string())
                .filter(|r: &String| !r.is_empty())
                .unwrap_or_else(|| "Related Device".into());

            if let Some(existing) = device
                .related_devices
                .iter_mut()
                .find(|rel| rel.related_device_id == request.related_device_id)
            {
                existing.relationship = relationship;
            } else {
                device.related_devices.push(RelatedDeviceRecord {
                    id: Uuid::new_v4().to_string(),
                    parent_device_id: request.parent_device_id.clone(),
                    related_device_id: request.related_device_id.clone(),
                    relationship,
                });
            }

            device.updated_at = now_iso();
            return Ok(device.clone());
        }
        Err(format!("Device {} not found", request.parent_device_id))
    })?;

    app.emit("device_updated", updated)
        .map_err(|err| err.to_string())
}

#[cfg(not(target_os = "android"))]
fn handle_pick_device_files(app: &AppHandle, state: &AppState) -> Result<(), String> {
    let Some(paths) = FileDialog::new()
        .set_title("Select device files")
        .pick_files()
    else {
        return Ok(());
    };

    #[derive(Serialize, Clone)]
    #[serde(rename_all = "camelCase")]
    struct PickedFilePayload {
        file_name: String,
        file_path: String,
        file_type: Option<String>,
        folder_name: Option<String>,
    }

    let mut payloads = Vec::new();
    for path in paths {
        let file_name = path
            .file_name()
            .map(|name| name.to_string_lossy().to_string())
            .unwrap_or_else(|| "file".into());
        let staged_path = state.stage_attachment(&path)?;
        let folder = path
            .parent()
            .and_then(|parent| parent.file_name())
            .map(|name| name.to_string_lossy().to_string());
        let file_type = MimeGuess::from_path(&path)
            .first_raw()
            .map(|mime| mime.to_string());

        payloads.push(PickedFilePayload {
            file_name,
            file_path: staged_path,
            file_type,
            folder_name: folder,
        });
    }

    if !payloads.is_empty() {
        app.emit("picked_device_files", payloads)
            .map_err(|err| err.to_string())?;
    }
    Ok(())
}

#[cfg(not(target_os = "android"))]
fn collect_files_in_dir(dir: &Path, files: &mut Vec<PathBuf>) -> Result<(), String> {
    let entries = fs::read_dir(dir).map_err(|err| err.to_string())?;
    for entry in entries {
        let entry = entry.map_err(|err| err.to_string())?;
        let path = entry.path();
        if path.is_dir() {
            collect_files_in_dir(&path, files)?;
        } else if path.is_file() {
            files.push(path);
        }
    }
    Ok(())
}

#[cfg(not(target_os = "android"))]
fn handle_pick_device_folder(app: &AppHandle, state: &AppState) -> Result<(), String> {
    let Some(folder_path) = FileDialog::new()
        .set_title("Select device folder")
        .pick_folder()
    else {
        return Ok(());
    };

    #[derive(Serialize, Clone)]
    #[serde(rename_all = "camelCase")]
    struct PickedFilePayload {
        file_name: String,
        file_path: String,
        file_type: Option<String>,
        folder_name: Option<String>,
    }

    let top_level_folder = folder_path
        .file_name()
        .map(|name| name.to_string_lossy().to_string());

    let mut discovered_files = Vec::new();
    collect_files_in_dir(&folder_path, &mut discovered_files)?;
    discovered_files.sort();

    let mut payloads = Vec::new();
    for path in discovered_files {
        let file_name = path
            .file_name()
            .map(|name| name.to_string_lossy().to_string())
            .unwrap_or_else(|| "file".into());
        let staged_path = state.stage_attachment(&path)?;
        let file_type = MimeGuess::from_path(&path)
            .first_raw()
            .map(|mime| mime.to_string());
        let folder_name = path
            .strip_prefix(&folder_path)
            .ok()
            .and_then(|relative| relative.parent())
            .map(|parent| {
                parent
                    .iter()
                    .map(|segment| segment.to_string_lossy().to_string())
                    .collect::<Vec<_>>()
                    .join("/")
            })
            .and_then(|relative| {
                let trimmed = relative.trim().trim_matches('/').to_string();
                if trimmed.is_empty() {
                    top_level_folder.clone()
                } else if let Some(root) = &top_level_folder {
                    Some(format!("{root}/{trimmed}"))
                } else {
                    Some(trimmed)
                }
            });

        payloads.push(PickedFilePayload {
            file_name,
            file_path: staged_path,
            file_type,
            folder_name,
        });
    }

    if !payloads.is_empty() {
        app.emit("picked_device_files", payloads)
            .map_err(|err| err.to_string())?;
    }
    Ok(())
}

#[cfg(target_os = "android")]
fn handle_pick_device_files(app: &AppHandle, _state: &AppState) -> Result<(), String> {
    let _ = app.emit(
        "transfer_info",
        json!({
            "message": "Device file picking is not available on Android builds yet."
        }),
    );
    Ok(())
}

#[cfg(target_os = "android")]
fn handle_pick_device_folder(app: &AppHandle, _state: &AppState) -> Result<(), String> {
    let _ = app.emit(
        "transfer_info",
        json!({
            "message": "Device folder picking is not available on Android builds yet."
        }),
    );
    Ok(())
}

fn handle_request_file_preview(app: &AppHandle, payload: Option<Value>) -> Result<(), String> {
    let request: FilePreviewRequestPayload = parse_payload(payload)?;
    let path = PathBuf::from(&request.file_path);
    if !path.exists() {
        return Ok(());
    }

    let mime = MimeGuess::from_path(&path)
        .first_raw()
        .unwrap_or("application/octet-stream")
        .to_string();

    if !mime.starts_with("image/") && !mime.ends_with("pdf") {
        return Ok(());
    }

    let bytes = fs::read(&path).map_err(|err| err.to_string())?;
    if bytes.len() > PREVIEW_SIZE_LIMIT {
        return Ok(());
    }

    #[derive(Serialize, Clone)]
    #[serde(rename_all = "camelCase")]
    struct PreviewPayload {
        file_name: String,
        preview_data: String,
    }

    let preview = PreviewPayload {
        file_name: request.file_name,
        preview_data: format!("data:{};base64,{}", mime, BASE64_ENGINE.encode(bytes)),
    };

    app.emit("file_preview_data", preview)
        .map_err(|err| err.to_string())
}

fn handle_open_file(app: &AppHandle, payload: Option<Value>) -> Result<(), String> {
    let request: OpenFilePayload = parse_payload(payload)?;
    let path = PathBuf::from(&request.file_path);
    if path.exists() {
        app.opener()
            .open_path(path_to_string(&path), None::<String>)
            .map_err(|err| err.to_string())?;
    }
    Ok(())
}

fn handle_open_url(app: &AppHandle, payload: Option<Value>) -> Result<(), String> {
    let request: OpenUrlPayload = parse_payload(payload)?;
    app.opener()
        .open_url(request.url, None::<String>)
        .map_err(|err| err.to_string())
}

#[cfg(not(target_os = "android"))]
fn handle_set_theme(app: &AppHandle, payload: Option<Value>) -> Result<(), String> {
    let request: SetThemePayload = parse_payload(payload)?;
    if let Some(window) = app.get_webview_window("main") {
        let theme = match request.theme.to_lowercase().as_str() {
            "dark" => Some(Theme::Dark),
            "light" => Some(Theme::Light),
            _ => None,
        };
        let _ = window.set_theme(theme);
    }
    Ok(())
}

#[cfg(target_os = "android")]
fn handle_set_theme(app: &AppHandle, payload: Option<Value>) -> Result<(), String> {
    let request: SetThemePayload = parse_payload(payload)?;
    let _ = app.emit(
        "transfer_info",
        json!({
            "message": format!(
                "Theme preference '{}' recorded, but runtime theming isn't supported on Android builds yet.",
                request.theme
            )
        }),
    );
    Ok(())
}

fn handle_get_data_path(app: &AppHandle, state: &AppState) -> Result<(), String> {
    let db_path = state.data_path.with_file_name("iotlocker.db");
    app.emit(
        "settings_paths",
        json!({
            "dataPath": path_to_string(&db_path),
            "attachmentsDir": path_to_string(&state.attachments_dir),
        }),
    )
    .map_err(|err| err.to_string())
}

fn handle_create_collection(
    app: &AppHandle,
    state: &AppState,
    payload: Option<Value>,
) -> Result<(), String> {
    let request: CreateCollectionPayload = parse_payload(payload)?;
    let now = now_iso();
    let record = CollectionRecord {
        id: Uuid::new_v4().to_string(),
        name: request.name.trim().to_string(),
        description: normalize_optional_text(&request.description),
        device_ids: Vec::new(),
        created_at: now.clone(),
        updated_at: now,
    };

    let created = state.write(|data| {
        data.collections.push(record.clone());
        Ok(record)
    })?;

    emit_collections_update(app, state)?;
    emit_collection_updated(app, &created)
}

fn handle_delete_collection(
    app: &AppHandle,
    state: &AppState,
    payload: Option<Value>,
) -> Result<(), String> {
    let request: DeleteCollectionPayload = parse_payload(payload)?;
    let removed = state.write(|data| {
        let len_before = data.collections.len();
        data.collections.retain(|c| c.id != request.id);
        if len_before == data.collections.len() {
            return Err(format!("Collection {} not found", request.id));
        }
        Ok(())
    });

    if removed.is_err() {
        return Ok(());
    }

    emit_collections_update(app, state)?;
    app.emit("collection_deleted", request.id)
        .map_err(|err| err.to_string())
}

fn handle_add_device_to_collection(
    app: &AppHandle,
    state: &AppState,
    payload: Option<Value>,
) -> Result<(), String> {
    let request: CollectionDevicePayload = parse_payload(payload)?;
    let mut updated = None;

    state.write(|data| {
        if let Some(collection) = data
            .collections
            .iter_mut()
            .find(|c| c.id == request.collection_id)
        {
            if !collection
                .device_ids
                .iter()
                .any(|id| id == &request.device_id)
            {
                collection.device_ids.push(request.device_id.clone());
                collection.updated_at = now_iso();
                updated = Some(collection.clone());
            }
            return Ok(());
        }
        Err(format!("Collection {} not found", request.collection_id))
    })?;

    if let Some(record) = updated {
        emit_collection_updated(app, &record)?;
        emit_collection_members(app, &record.id, record.device_ids)?;
    }
    Ok(())
}

fn handle_remove_device_from_collection(
    app: &AppHandle,
    state: &AppState,
    payload: Option<Value>,
) -> Result<(), String> {
    let request: CollectionDevicePayload = parse_payload(payload)?;
    let mut updated = None;

    state.write(|data| {
        if let Some(collection) = data
            .collections
            .iter_mut()
            .find(|c| c.id == request.collection_id)
        {
            let before = collection.device_ids.len();
            collection.device_ids.retain(|id| id != &request.device_id);
            if before != collection.device_ids.len() {
                collection.updated_at = now_iso();
                updated = Some(collection.clone());
            }
            return Ok(());
        }
        Err(format!("Collection {} not found", request.collection_id))
    })?;

    if let Some(record) = updated {
        emit_collection_updated(app, &record)?;
        emit_collection_members(app, &record.id, record.device_ids)?;
    }
    Ok(())
}

fn handle_request_collection_members(
    app: &AppHandle,
    state: &AppState,
    payload: Option<Value>,
) -> Result<(), String> {
    let request: RequestCollectionMembersPayload = parse_payload(payload)?;
    if let Some(device_ids) = state.read(|data| {
        data.collections
            .iter()
            .find(|c| c.id == request.collection_id)
            .map(|c| c.device_ids.clone())
    })? {
        emit_collection_members(app, &request.collection_id, device_ids)?;
    }
    Ok(())
}

#[cfg(not(target_os = "android"))]
fn handle_export_data(
    app: &AppHandle,
    state: &AppState,
    payload: Option<Value>,
) -> Result<(), String> {
    let result = (|| -> Result<(), String> {
        let options: ExportOptionsPayload = parse_payload(payload.clone())?;
        let dialog = FileDialog::new().set_title("Export IoTLocker data");
        let dialog = if options.bundle_files {
            dialog.add_filter("IoTLocker Bundle", &["zip"])
        } else {
            dialog.add_filter("IoTLocker JSON", &["json"])
        };

        let Some(mut path) = dialog.save_file() else {
            app.emit("transfer_info", json!({ "message": "Export cancelled" }))
                .map_err(|err| err.to_string())?;
            return Ok(());
        };

        let (devices, collections) = state.read(|data| {
            let ids = options
                .device_ids
                .clone()
                .map(|list: Vec<String>| list.into_iter().collect::<HashSet<_>>());

            let devices: Vec<DeviceRecord> = data
                .devices
                .iter()
                .filter(|device| {
                    if let Some(ref allowed) = ids {
                        allowed.contains(&device.id)
                    } else {
                        true
                    }
                })
                .cloned()
                .collect();

            let collections = if options.include_collections {
                data.collections.clone()
            } else {
                Vec::new()
            };

            (devices, collections)
        })?;

        let mut bundle = ExportBundle {
            devices,
            collections,
        };
        let use_zip = options.bundle_files || is_zip_path(&path);

        if use_zip {
            if !is_zip_path(&path) {
                path.set_extension("zip");
            }
            let attachments =
                collect_bundle_attachments(&mut bundle.devices, &state.attachments_dir);
            write_bundle_zip(&path, &bundle, &attachments)?;
        } else {
            if path.extension().is_none() {
                path.set_extension("json");
            }
            let bytes = serde_json::to_vec_pretty(&bundle).map_err(|err| err.to_string())?;
            fs::write(&path, bytes).map_err(|err| err.to_string())?;
        }

        let device_count = bundle.devices.len() as u32;
        let relationship_count: u32 = bundle
            .devices
            .iter()
            .map(|device| device.related_devices.len() as u32)
            .sum();
        let collection_count = bundle.collections.len() as u32;

        app.emit(
            "export_complete",
            json!({
                "filePath": path_to_string(&path),
                "deviceCount": device_count,
                "collectionCount": collection_count,
                "relationshipCount": relationship_count,
            }),
        )
        .map_err(|err| err.to_string())?;

        Ok(())
    })();

    match result {
        Ok(_) => Ok(()),
        Err(err) => {
            let _ = app.emit("export_failed", json!({ "message": err.clone() }));
            Err(err)
        }
    }
}

#[cfg(target_os = "android")]
fn handle_export_data(
    app: &AppHandle,
    _state: &AppState,
    payload: Option<Value>,
) -> Result<(), String> {
    let _: ExportOptionsPayload = parse_payload(payload)?;
    let message = "Exporting data is not available on Android builds yet.".to_string();
    let _ = app.emit("export_failed", json!({ "message": message.clone() }));
    Err(message)
}

#[cfg(not(target_os = "android"))]
fn handle_import_data(
    app: &AppHandle,
    state: &AppState,
    payload: Option<Value>,
) -> Result<(), String> {
    let result = (|| -> Result<(), String> {
        let options: ImportOptionsPayload = parse_payload(payload.clone())?;
        let dialog = FileDialog::new().set_title("Import IoTLocker data");
        let dialog = if options.bundle_files {
            dialog.add_filter("IoTLocker Bundle", &["zip"])
        } else {
            dialog.add_filter("IoTLocker JSON", &["json"])
        };

        let Some(path) = dialog.pick_file() else {
            app.emit("transfer_info", json!({ "message": "Import cancelled" }))
                .map_err(|err| err.to_string())?;
            return Ok(());
        };

        let imported: PersistedData = if looks_like_zip(&path)? {
            import_bundle_zip(&path, state)?
        } else {
            let bytes = fs::read(&path).map_err(|err| err.to_string())?;
            serde_json::from_slice(&bytes).map_err(|err| err.to_string())?
        };
        let device_count = imported.devices.len() as u32;
        let relationship_count: u32 = imported
            .devices
            .iter()
            .map(|device| device.related_devices.len() as u32)
            .sum();
        let collection_count = imported.collections.len() as u32;

        state.write(|data| {
            *data = imported.clone();
            Ok(())
        })?;

        emit_devices_update(app, state)?;
        emit_collections_update(app, state)?;

        app.emit(
            "import_complete",
            json!({
                "deviceCount": device_count,
                "collectionCount": collection_count,
                "relationshipCount": relationship_count,
            }),
        )
        .map_err(|err| err.to_string())?;

        Ok(())
    })();

    match result {
        Ok(_) => Ok(()),
        Err(err) => {
            let _ = app.emit("import_failed", json!({ "message": err.clone() }));
            Err(err)
        }
    }
}

#[cfg(target_os = "android")]
fn handle_import_data(
    app: &AppHandle,
    _state: &AppState,
    payload: Option<Value>,
) -> Result<(), String> {
    let _: ImportOptionsPayload = parse_payload(payload)?;
    let message = "Importing data is not available on Android builds yet.".to_string();
    let _ = app.emit("import_failed", json!({ "message": message.clone() }));
    Err(message)
}
