export interface DeviceFile {
  id: string;
  fileName: string;
  filePath: string;
  fileType?: string | null;
  folderName?: string | null;

  // Foreign Key
  deviceId: string;
}
