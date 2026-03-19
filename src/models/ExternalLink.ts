export interface ExternalLink {
  id: string;
  title: string;
  url: string;

  // Foreign Key
  deviceId: string;
}
