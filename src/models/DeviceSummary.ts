import type { RelatedDevice } from "./RelatedDevice";

export interface DeviceSummary {
  id: string;
  name: string;
  manufacturer: string;
  modelNumber?: string | null;

  tags: string[];

  isFavorite: boolean;

  description?: string | null;
  markdownNotes?: string | null;

  relatedDevices?: RelatedDevice[];

  createdAt: string;
  updatedAt: string;
}
