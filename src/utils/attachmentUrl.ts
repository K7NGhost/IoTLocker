import { convertFileSrc } from "@tauri-apps/api/core";
import { isNativeHostAvailable } from "./nativeBridge";

export function getAttachmentUrl(
  filePath: string | null | undefined,
): string | null {
  if (!filePath) return null;
  if (!isNativeHostAvailable()) return null;

  try {
    return convertFileSrc(filePath);
  } catch {
    return null;
  }
}
