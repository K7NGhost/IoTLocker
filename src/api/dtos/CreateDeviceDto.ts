export interface CreateDeviceFileDto {
  fileName: string;
  filePath?: string | null;
  fileType?: string | null;
  folderName?: string | null;
  // WinUI-native file pick token (StorageApplicationPermissions.FutureAccessList)
  // Used by the host to copy files into app storage when the device is saved.
  accessToken?: string | null;
}

export interface CreateExternalLinkDto {
  title: string;
  url: string;
}

// Request payload sent across the WebView2 bridge to WinUI.
export interface CreateDeviceDto {
  id?: string;
  name: string;
  manufacturer?: string | null;
  modelNumber?: string | null;

  tags: string[];

  isFavorite: boolean;
  hasDatasheet: boolean;

  description?: string | null;

  files: CreateDeviceFileDto[];
  folderNames?: string[];
  externalLinks: CreateExternalLinkDto[];

  markdownNotes?: string | null;
  extractionMethod?: string | null;
}
