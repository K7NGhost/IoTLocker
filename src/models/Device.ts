import type { DeviceFile } from "./DeviceFile";
import type { ExternalLink } from "./ExternalLink";
import type { RelatedDevice } from "./RelatedDevice";

export interface Device {
  id: string;
  name: string;
  manufacturer: string;
  modelNumber: string;

  tags: string[];

  isFavorite: boolean;
  hasDatasheet: boolean;

  description?: string | null;

  files: DeviceFile[];
  externalLinks: ExternalLink[];

  markdownNotes?: string | null;

  relatedDevices: RelatedDevice[];

  extractionMethod?: string | null;
  folderNames?: string[];

  createdAt: string;
  updatedAt: string;
}
