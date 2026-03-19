import type { AppDispatch } from "../state/store";
import {
  devicesReceived,
  deviceUpserted,
  devicesSourceChanged,
} from "../state/devicesSlice";
import type { DeviceSummary } from "../models/DeviceSummary";
import type { RelatedDevice } from "../models/RelatedDevice";
import {
  collectionsListReceived,
  collectionUpserted,
  collectionDeleted,
  collectionMembersReceived,
} from "../state/collectionsSlice";
import type { Collection } from "../state/collectionsSlice";
import {
  isNativeHostAvailable,
  sendBridgeCommand,
  subscribeNativeEvent,
} from "../utils/nativeBridge";

let registered = false;
let bootstrapRequested = false;

function isBridgeDebugEnabled() {
  return Boolean(import.meta.env?.DEV);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((v): v is string => typeof v === "string");
}

function preferStringArray(a: string[], b: string[]): string[] {
  return a.length > 0 ? a : b;
}

function asBoolean(value: unknown): boolean {
  return typeof value === "boolean" ? value : false;
}

function normalizeRelatedDevices(value: unknown): RelatedDevice[] {
  if (!Array.isArray(value)) return [];
  const rels: RelatedDevice[] = [];
  for (const item of value) {
    if (!isRecord(item)) continue;
    const id = asString(item.id) || asString(item.Id);
    const parentDeviceId =
      asString(item.parentDeviceId) || asString(item.ParentDeviceId);
    const relatedDeviceId =
      asString(item.relatedDeviceId) || asString(item.RelatedDeviceId);
    if (!id || !parentDeviceId || !relatedDeviceId) continue;
    rels.push({
      id,
      parentDeviceId,
      relatedDeviceId,
      relationship:
        asString(item.relationship) || asString(item.Relationship) || "",
    });
  }
  return rels;
}

function normalizeDeviceSummary(raw: unknown): DeviceSummary | null {
  if (!isRecord(raw)) return null;

  const name = (asString(raw.name) || asString(raw.Name)).trim();
  const manufacturer = (
    asString(raw.manufacturer) || asString(raw.Manufacturer)
  ).trim();
  const modelNumber = (
    asString(raw.modelNumber) || asString(raw.ModelNumber)
  ).trim();

  // Prefer host-provided id; otherwise synthesize a stable id from identifying fields.
  const id =
    (asString(raw.id) || asString(raw.Id)).trim() ||
    [name, manufacturer, modelNumber].filter(Boolean).join("|") ||
    name;

  if (!id) return null;

  return {
    id,
    name: name || id,
    manufacturer,
    modelNumber: modelNumber || null,
    tags: preferStringArray(asStringArray(raw.tags), asStringArray(raw.Tags)),
    isFavorite: asBoolean(raw.isFavorite) || asBoolean(raw.IsFavorite),
    description: asString(raw.description) || asString(raw.Description) || null,
    markdownNotes:
      asString(raw.markdownNotes) || asString(raw.MarkdownNotes) || null,
    relatedDevices: normalizeRelatedDevices(
      raw.relatedDevices ?? (raw as any).RelatedDevices,
    ),
    createdAt: asString(raw.createdAt) || asString(raw.CreatedAt),
    updatedAt: asString(raw.updatedAt) || asString(raw.UpdatedAt),
  };
}

function asNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function normalizeCollection(raw: unknown): Collection | null {
  if (!isRecord(raw)) return null;

  const id = (asString(raw.id) || asString(raw.Id)).trim();
  if (!id) return null;

  const name = (asString(raw.name) || asString(raw.Name)).trim() || id;
  const description = asString(raw.description) || asString(raw.Description);

  const createdAt = asString(raw.createdAt) || asString(raw.CreatedAt);
  const updatedAt = asString(raw.updatedAt) || asString(raw.UpdatedAt);
  const deviceCount =
    asNumber((raw as any).deviceCount) ?? asNumber((raw as any).DeviceCount);

  return {
    id,
    name,
    description: description || null,
    deviceCount: deviceCount ?? null,
    createdAt,
    updatedAt,
  };
}

export function registerBridgeReduxListeners(dispatch: AppDispatch) {
  if (registered) return;
  registered = true;

  if (isBridgeDebugEnabled()) {
    console.log("[bridgeRedux] Registering bridge listeners");
  }

  const hostAvailable = isNativeHostAvailable();

  if (hostAvailable && !bootstrapRequested) {
    bootstrapRequested = true;
    void sendBridgeCommand("request_devices");
    void sendBridgeCommand("request_collections");
  } else if (isBridgeDebugEnabled()) {
    console.log(
      "[bridgeRedux] Native host not available; using local data only",
    );
  }

  if (!hostAvailable) {
    return;
  }

  // WinUI -> WebView2: list refresh
  subscribeNativeEvent("devices_update", (payload: unknown) => {
    if (isBridgeDebugEnabled()) {
      const len = Array.isArray(payload) ? payload.length : undefined;
      console.log("[bridgeRedux] devices_update received", {
        isArray: Array.isArray(payload),
        length: len,
      });
    }

    if (!Array.isArray(payload)) {
      dispatch(devicesReceived([]));
      return;
    }

    let dropped = 0;
    const normalized: DeviceSummary[] = [];
    for (const item of payload) {
      const device = normalizeDeviceSummary(item);
      if (!device) {
        dropped++;
        if (isBridgeDebugEnabled()) {
          // Avoid logging entire payload; just surface shape hints.
          console.log("[bridgeRedux] Dropped invalid device", {
            keys: isRecord(item) ? Object.keys(item) : undefined,
          });
        }
        continue;
      }
      normalized.push(device);
    }

    if (isBridgeDebugEnabled()) {
      console.log("[bridgeRedux] devices_update normalized", {
        accepted: normalized.length,
        dropped,
      });
    }

    dispatch(devicesSourceChanged("real"));
    dispatch(devicesReceived(normalized));
  });

  // WinUI -> WebView2: single-device incremental update (used for favorite toggles).
  subscribeNativeEvent("device_updated", (payload: unknown) => {
    const normalized = normalizeDeviceSummary(payload);
    if (!normalized) return;
    dispatch(deviceUpserted(normalized));
  });

  // WinUI -> WebView2: collections list refresh
  subscribeNativeEvent("collections_update", (payload: unknown) => {
    if (!Array.isArray(payload)) {
      dispatch(collectionsListReceived([]));
      return;
    }

    const normalized: Collection[] = [];
    for (const item of payload) {
      const c = normalizeCollection(item);
      if (c) normalized.push(c);
    }

    dispatch(collectionsListReceived(normalized));
  });

  subscribeNativeEvent("collection_updated", (payload: unknown) => {
    const c = normalizeCollection(payload);
    if (!c) return;
    dispatch(collectionUpserted(c));
  });

  subscribeNativeEvent("collection_deleted", (payload: unknown) => {
    if (typeof payload === "string") {
      dispatch(collectionDeleted(payload));
      return;
    }
    if (!isRecord(payload)) return;
    const id = (asString(payload.id) || asString(payload.Id)).trim();
    if (!id) return;
    dispatch(collectionDeleted(id));
  });

  subscribeNativeEvent("collection_members_update", (payload: unknown) => {
    if (!isRecord(payload)) return;
    const collectionId = (
      asString(payload.collectionId) || asString(payload.CollectionId)
    ).trim();
    if (!collectionId) return;
    const deviceIds = asStringArray(
      payload.deviceIds ?? (payload as any).DeviceIds,
    );
    dispatch(collectionMembersReceived({ collectionId, deviceIds }));
  });
}
