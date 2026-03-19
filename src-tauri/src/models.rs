use chrono::Utc;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceFileRecord {
    pub id: String,
    pub file_name: String,
    pub file_path: String,
    #[serde(default)]
    pub file_type: Option<String>,
    #[serde(default)]
    pub folder_name: Option<String>,
    #[serde(default)]
    pub is_datasheet: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExternalLinkRecord {
    pub id: String,
    pub title: String,
    pub url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RelatedDeviceRecord {
    pub id: String,
    pub parent_device_id: String,
    pub related_device_id: String,
    pub relationship: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceRecord {
    pub id: String,
    pub name: String,
    pub manufacturer: String,
    #[serde(default)]
    pub model_number: Option<String>,
    #[serde(default)]
    pub tags: Vec<String>,
    pub is_favorite: bool,
    pub has_datasheet: bool,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub files: Vec<DeviceFileRecord>,
    #[serde(default)]
    pub folder_names: Vec<String>,
    #[serde(default)]
    pub external_links: Vec<ExternalLinkRecord>,
    #[serde(default)]
    pub markdown_notes: Option<String>,
    #[serde(default)]
    pub related_devices: Vec<RelatedDeviceRecord>,
    #[serde(default)]
    pub extraction_method: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

impl DeviceRecord {
    pub fn summary(&self) -> DeviceSummaryPayload {
        DeviceSummaryPayload {
            id: self.id.clone(),
            name: self.name.clone(),
            manufacturer: self.manufacturer.clone(),
            model_number: self.model_number.clone(),
            tags: self.tags.clone(),
            is_favorite: self.is_favorite,
            description: self.description.clone(),
            markdown_notes: self.markdown_notes.clone(),
            related_devices: Some(self.related_devices.clone()),
            created_at: self.created_at.clone(),
            updated_at: self.updated_at.clone(),
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceSummaryPayload {
    pub id: String,
    pub name: String,
    pub manufacturer: String,
    #[serde(default)]
    pub model_number: Option<String>,
    pub tags: Vec<String>,
    pub is_favorite: bool,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub markdown_notes: Option<String>,
    #[serde(default)]
    pub related_devices: Option<Vec<RelatedDeviceRecord>>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CollectionRecord {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub device_ids: Vec<String>,
    pub created_at: String,
    pub updated_at: String,
}

impl CollectionRecord {
    pub fn to_payload(&self) -> CollectionPayload {
        CollectionPayload {
            id: self.id.clone(),
            name: self.name.clone(),
            description: self.description.clone(),
            device_count: Some(self.device_ids.len() as u32),
            created_at: self.created_at.clone(),
            updated_at: self.updated_at.clone(),
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CollectionPayload {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub device_count: Option<u32>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PersistedData {
    #[serde(default)]
    pub devices: Vec<DeviceRecord>,
    #[serde(default)]
    pub collections: Vec<CollectionRecord>,
}

impl PersistedData {
    pub fn seed() -> Self {
        let now = Utc::now().to_rfc3339();
        let device_id = Uuid::new_v4().to_string();
        let device = DeviceRecord {
            id: device_id.clone(),
            name: "ESP32 Dev Board".into(),
            manufacturer: "Espressif".into(),
            model_number: Some("ESP32-WROOM-32".into()),
            tags: vec!["wifi".into(), "ble".into(), "dev-kit".into()],
            is_favorite: true,
            has_datasheet: true,
            description: Some(
                "Powerful WiFi + BLE microcontroller ideal for IoT and embedded builds.".into(),
            ),
            files: Vec::new(),
            folder_names: Vec::new(),
            external_links: vec![ExternalLinkRecord {
                id: Uuid::new_v4().to_string(),
                title: "Product page".into(),
                url: "https://www.espressif.com/en/products/socs/esp32".into(),
            }],
            markdown_notes: Some(
                "# ESP32 Notes\n\nPrimary development board for experiments.".into(),
            ),
            related_devices: Vec::new(),
            extraction_method: Some("Manual".into()),
            created_at: now.clone(),
            updated_at: now.clone(),
        };

        let collection = CollectionRecord {
            id: Uuid::new_v4().to_string(),
            name: "Starter Kits".into(),
            description: Some("Boards we use most often.".into()),
            device_ids: vec![device_id.clone()],
            created_at: now.clone(),
            updated_at: now.clone(),
        };

        Self {
            devices: vec![device],
            collections: vec![collection],
        }
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateDevicePayload {
    pub name: String,
    #[serde(default)]
    pub manufacturer: Option<String>,
    #[serde(default)]
    pub model_number: Option<String>,
    #[serde(default)]
    pub tags: Vec<String>,
    pub is_favorite: bool,
    pub has_datasheet: bool,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub files: Vec<DeviceFileInput>,
    #[serde(default)]
    pub folder_names: Vec<String>,
    #[serde(default)]
    pub external_links: Vec<ExternalLinkInput>,
    #[serde(default)]
    pub markdown_notes: Option<String>,
    #[serde(default)]
    pub extraction_method: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateDevicePayload {
    #[serde(alias = "Id")]
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub manufacturer: Option<String>,
    #[serde(default)]
    pub model_number: Option<String>,
    #[serde(default)]
    pub tags: Vec<String>,
    pub is_favorite: bool,
    pub has_datasheet: bool,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub files: Vec<DeviceFileInput>,
    #[serde(default)]
    pub folder_names: Vec<String>,
    #[serde(default)]
    pub external_links: Vec<ExternalLinkInput>,
    #[serde(default)]
    pub markdown_notes: Option<String>,
    #[serde(default)]
    pub extraction_method: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceFileInput {
    pub file_name: String,
    #[serde(default)]
    pub file_path: Option<String>,
    #[serde(default)]
    pub file_type: Option<String>,
    #[serde(default)]
    pub folder_name: Option<String>,
    #[serde(default)]
    pub access_token: Option<String>,
    #[serde(default)]
    pub is_datasheet: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExternalLinkInput {
    pub title: String,
    pub url: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RequestDevicePayload {
    #[serde(alias = "Id")]
    pub id: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetFavoritePayload {
    #[serde(alias = "Id")]
    pub id: String,
    pub is_favorite: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetMarkdownPayload {
    #[serde(alias = "Id")]
    pub id: String,
    #[serde(default)]
    pub markdown_notes: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeleteDevicePayload {
    #[serde(alias = "Id")]
    pub id: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AddRelationshipPayload {
    #[serde(alias = "ParentDeviceId")]
    pub parent_device_id: String,
    #[serde(alias = "RelatedDeviceId")]
    pub related_device_id: String,
    #[serde(default)]
    pub relationship: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateCollectionPayload {
    pub name: String,
    #[serde(default)]
    pub description: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeleteCollectionPayload {
    #[serde(alias = "Id")]
    pub id: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CollectionDevicePayload {
    #[serde(alias = "CollectionId")]
    pub collection_id: String,
    #[serde(alias = "DeviceId")]
    pub device_id: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RequestCollectionMembersPayload {
    #[serde(alias = "CollectionId")]
    pub collection_id: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FilePreviewRequestPayload {
    pub file_name: String,
    pub file_path: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PickDeviceFilesPayload {
    #[serde(default)]
    pub device_name: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportOptionsPayload {
    pub include_relationships: bool,
    pub include_notes: bool,
    pub include_files: bool,
    pub bundle_files: bool,
    pub include_collections: bool,
    #[serde(default)]
    pub device_ids: Option<Vec<String>>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportOptionsPayload {
    pub include_relationships: bool,
    pub include_notes: bool,
    pub include_files: bool,
    pub bundle_files: bool,
    pub include_collections: bool,
    pub merge_collections_by_name: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetThemePayload {
    pub theme: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenUrlPayload {
    pub url: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenFilePayload {
    pub file_path: String,
}
