import type { CollectionsState } from "./collectionsSlice";

const STORAGE_KEY = "iotlocker.collections.v1";

function safeParse(json: string | null): CollectionsState | undefined {
  if (!json) return undefined;
  try {
    const raw = JSON.parse(json) as unknown;
    if (!raw || typeof raw !== "object") return undefined;

    // Minimal structural validation: must have ids/entities/memberships.
    const obj = raw as any;
    if (!Array.isArray(obj.ids)) return undefined;
    if (!obj.entities || typeof obj.entities !== "object") return undefined;
    if (!obj.memberships || typeof obj.memberships !== "object")
      return undefined;

    return obj as CollectionsState;
  } catch {
    return undefined;
  }
}

export function loadCollectionsState(): CollectionsState | undefined {
  if (typeof window === "undefined") return undefined;
  try {
    return safeParse(window.localStorage.getItem(STORAGE_KEY));
  } catch {
    return undefined;
  }
}

export function saveCollectionsState(state: CollectionsState) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage errors
  }
}
