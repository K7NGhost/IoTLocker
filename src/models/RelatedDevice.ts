export interface RelatedDevice {
  id: string;

  // Parent device (the device this record belongs to)
  parentDeviceId: string;

  // The device that is referenced
  relatedDeviceId: string;

  // Relationship description (e.g. "Successor", "Variant", "Compatible With")
  relationship: string;
}
