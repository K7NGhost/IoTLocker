import { invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import {
  mkdir,
  readFile,
  writeFile,
  writeTextFile,
} from "@tauri-apps/plugin-fs";
import { emitLocalEvent } from "./localEvents";
import { getAttachmentsDir, getDb } from "./sqlite";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";

type AnyRecord = Record<string, any>;

const LOCAL_COMMANDS = new Set([
  "request_devices",
  "request_device",
  "request_collections",
  "request_collection_members",
  "add_device",
  "update_device",
  "delete_device",
  "set_favorite",
  "set_markdown_notes",
  "add_relationship",
  "create_collection",
  "delete_collection",
  "add_device_to_collection",
  "remove_device_from_collection",
  "export_data",
  "import_data",
]);

let opQueue: Promise<unknown> = Promise.resolve();

function enqueueOp<T>(fn: () => Promise<T>): Promise<T> {
  const next = opQueue.then(fn, fn);
  opQueue = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

type DbDevice = {
  id: string;
  name: string;
  manufacturer: string | null;
  model_number: string | null;
  is_favorite: number;
  has_datasheet: number;
  description: string | null;
  markdown_notes: string | null;
  extraction_method: string | null;
  created_at: string;
  updated_at: string;
};

type DbRelated = {
  id: string;
  parent_device_id: string;
  related_device_id: string;
  relationship: string | null;
};

type DbFile = {
  id: string;
  device_id: string;
  file_name: string;
  file_path: string | null;
  file_type: string | null;
  folder_name: string | null;
  is_datasheet: number;
  access_token: string | null;
};

type DbLink = {
  id: string;
  device_id: string;
  title: string | null;
  url: string | null;
};

type DbFolder = {
  device_id: string;
  name: string;
};

type DbCollection = {
  id: string;
  name: string;
  description: string | null;
  created_at: string;
  updated_at: string;
};

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function asBool(value: unknown): boolean {
  return Boolean(value);
}

function asOptionalText(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") return value;
  return String(value);
}

function normalizeStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((v): v is string => typeof v === "string");
}

function nowIso(): string {
  return new Date().toISOString();
}

function createId(prefix = "d"): string {
  const anyCrypto = (globalThis as any)?.crypto as
    | { randomUUID?: () => string }
    | undefined;
  if (anyCrypto?.randomUUID) return anyCrypto.randomUUID();
  return `${prefix}_${Date.now().toString(36)}_${Math.random()
    .toString(36)
    .slice(2)}`;
}

function normalizePath(input: string): string {
  return input.replace(/\\/g, "/");
}

function dirname(input: string): string {
  const normalized = normalizePath(input);
  const idx = normalized.lastIndexOf("/");
  if (idx === -1) return "";
  return normalized.slice(0, idx);
}

async function ensureParentDir(path: string) {
  const dir = dirname(path);
  if (!dir) return;
  await mkdir(dir, { recursive: true });
}

async function finalizeAttachments(
  deviceId: string,
  files: AnyRecord[],
): Promise<AnyRecord[]> {
  const candidates = files.filter((f) => typeof f?.filePath === "string");
  if (candidates.length === 0) return files;

  try {
    const results = (await invoke("finalize_attachments", {
      payload: {
        deviceId,
        files: candidates.map((f) => ({
          fileName: String(f?.fileName ?? f?.FileName ?? ""),
          filePath: String(f?.filePath ?? f?.FilePath ?? ""),
        })),
      },
    })) as Array<{
      fileName: string;
      originalPath: string;
      filePath: string;
    }>;

    const byOriginal = new Map(
      results.map((r) => [r.originalPath, r.filePath] as const),
    );

    return files.map((file) => {
      const original = String(file?.filePath ?? "");
      const updated = byOriginal.get(original);
      if (!updated) return file;
      return { ...file, filePath: updated };
    });
  } catch (error) {
    console.warn("[sqliteBridge] finalize_attachments failed", error);
    return files;
  }
}

async function fetchDeviceTags(db: any) {
  const rows = (await db.select(
    "SELECT device_id, tag FROM device_tags",
  )) as Array<{ device_id: string; tag: string }>;
  const map = new Map<string, string[]>();
  rows.forEach((row) => {
    if (!map.has(row.device_id)) map.set(row.device_id, []);
    map.get(row.device_id)!.push(row.tag);
  });
  return map;
}

async function fetchRelatedDevices(db: any) {
  const rows = (await db.select(
    "SELECT id, parent_device_id, related_device_id, relationship FROM related_devices",
  )) as DbRelated[];
  const map = new Map<string, DbRelated[]>();
  rows.forEach((row) => {
    if (!map.has(row.parent_device_id)) map.set(row.parent_device_id, []);
    map.get(row.parent_device_id)!.push(row);
  });
  return map;
}

async function emitDevicesUpdate() {
  const db = await getDb();
  const devices = (await db.select(
    "SELECT * FROM devices ORDER BY name COLLATE NOCASE",
  )) as DbDevice[];
  const tagsById = await fetchDeviceTags(db);
  const relatedById = await fetchRelatedDevices(db);

  const payload = devices.map((device) => ({
    id: device.id,
    name: device.name,
    manufacturer: device.manufacturer ?? "",
    modelNumber: device.model_number ?? null,
    tags: tagsById.get(device.id) ?? [],
    isFavorite: Boolean(device.is_favorite),
    description: device.description ?? null,
    markdownNotes: device.markdown_notes ?? null,
    relatedDevices: (relatedById.get(device.id) ?? []).map((rel) => ({
      id: rel.id,
      parentDeviceId: rel.parent_device_id,
      relatedDeviceId: rel.related_device_id,
      relationship: rel.relationship ?? "Related Device",
    })),
    createdAt: device.created_at,
    updatedAt: device.updated_at,
  }));

  emitLocalEvent("devices_update", payload);
}

async function buildDeviceDetails(key: string) {
  const db = await getDb();
  const devices = (await db.select(
    "SELECT * FROM devices WHERE id = ? OR name = ? LIMIT 1",
    [key, key],
  )) as DbDevice[];
  const device = devices[0];
  if (!device) return null;

  const tags = (await db.select(
    "SELECT tag FROM device_tags WHERE device_id = ?",
    [device.id],
  )) as Array<{ tag: string }>;

  const files = (await db.select(
    "SELECT * FROM device_files WHERE device_id = ? ORDER BY file_name COLLATE NOCASE",
    [device.id],
  )) as DbFile[];

  const links = (await db.select(
    "SELECT * FROM external_links WHERE device_id = ? ORDER BY title COLLATE NOCASE",
    [device.id],
  )) as DbLink[];

  const rels = (await db.select(
    "SELECT * FROM related_devices WHERE parent_device_id = ?",
    [device.id],
  )) as DbRelated[];

  const folders = (await db.select(
    "SELECT name FROM device_folders WHERE device_id = ?",
    [device.id],
  )) as DbFolder[];

  return {
    id: device.id,
    name: device.name,
    manufacturer: device.manufacturer ?? "",
    modelNumber: device.model_number ?? null,
    tags: tags.map((t) => t.tag),
    isFavorite: Boolean(device.is_favorite),
    hasDatasheet: Boolean(device.has_datasheet),
    description: device.description ?? null,
    files: files.map((f) => ({
      id: f.id,
      fileName: f.file_name,
      filePath: f.file_path,
      fileType: f.file_type,
      folderName: f.folder_name,
      isDatasheet: Boolean(f.is_datasheet),
      accessToken: f.access_token ?? null,
    })),
    folderNames: folders.map((f) => f.name),
    externalLinks: links.map((l) => ({
      id: l.id,
      title: l.title ?? "Link",
      url: l.url ?? "",
    })),
    markdownNotes: device.markdown_notes ?? null,
    relatedDevices: rels.map((rel) => ({
      id: rel.id,
      parentDeviceId: rel.parent_device_id,
      relatedDeviceId: rel.related_device_id,
      relationship: rel.relationship ?? "Related Device",
    })),
    extractionMethod: device.extraction_method ?? null,
    createdAt: device.created_at,
    updatedAt: device.updated_at,
  };
}

async function emitDeviceDetails(id: string) {
  const payload = await buildDeviceDetails(id);
  if (!payload) return;
  emitLocalEvent("device_details", payload);
}

async function emitDeviceUpdated(id: string) {
  const payload = await buildDeviceDetails(id);
  if (!payload) return;
  emitLocalEvent("device_updated", payload);
}

async function emitCollectionsUpdate() {
  const db = await getDb();
  const collections = (await db.select(
    "SELECT * FROM collections ORDER BY name COLLATE NOCASE",
  )) as DbCollection[];
  const counts = (await db.select(
    "SELECT collection_id, COUNT(*) as count FROM collection_devices GROUP BY collection_id",
  )) as Array<{ collection_id: string; count: number }>;
  const countMap = new Map<string, number>();
  counts.forEach((c) => countMap.set(c.collection_id, c.count));

  const payload = collections.map((c) => ({
    id: c.id,
    name: c.name,
    description: c.description ?? null,
    deviceCount: countMap.get(c.id) ?? 0,
    createdAt: c.created_at,
    updatedAt: c.updated_at,
  }));
  emitLocalEvent("collections_update", payload);
}

async function emitCollectionUpdated(id: string) {
  const db = await getDb();
  const rows = (await db.select(
    "SELECT * FROM collections WHERE id = ? LIMIT 1",
    [id],
  )) as DbCollection[];
  const c = rows[0];
  if (!c) return;
  const counts = (await db.select(
    "SELECT COUNT(*) as count FROM collection_devices WHERE collection_id = ?",
    [id],
  )) as Array<{ count: number }>;
  const count = counts[0]?.count ?? 0;
  emitLocalEvent("collection_updated", {
    id: c.id,
    name: c.name,
    description: c.description ?? null,
    deviceCount: count,
    createdAt: c.created_at,
    updatedAt: c.updated_at,
  });
}

async function emitCollectionMembers(collectionId: string) {
  const db = await getDb();
  const rows = (await db.select(
    "SELECT device_id FROM collection_devices WHERE collection_id = ?",
    [collectionId],
  )) as Array<{ device_id: string }>;
  emitLocalEvent("collection_members_update", {
    collectionId,
    deviceIds: rows.map((r) => r.device_id),
  });
}

async function addDevice(payload: AnyRecord) {
  const db = await getDb();
  const id = asString(payload?.id ?? payload?.Id) || createId("d");
  const now = nowIso();
  const tags = normalizeStringArray(payload?.tags ?? payload?.Tags);
  const filesInput = Array.isArray(payload?.files ?? payload?.Files)
    ? (payload?.files ?? payload?.Files)
    : [];
  const linksInput = Array.isArray(
    payload?.externalLinks ?? payload?.ExternalLinks,
  )
    ? (payload?.externalLinks ?? payload?.ExternalLinks)
    : [];
  const relatedInput = Array.isArray(
    payload?.relatedDevices ?? payload?.RelatedDevices,
  )
    ? (payload?.relatedDevices ?? payload?.RelatedDevices)
    : [];

  const files = await finalizeAttachments(id, filesInput);

  await db.execute("BEGIN");
  let began = true;
  try {
    await db.execute(
      `INSERT INTO devices
        (id, name, manufacturer, model_number, is_favorite, has_datasheet, description, markdown_notes, extraction_method, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        asString(payload?.name ?? payload?.Name),
        asString(payload?.manufacturer ?? payload?.Manufacturer),
        asString(payload?.modelNumber ?? payload?.ModelNumber),
        asBool(payload?.isFavorite ?? payload?.IsFavorite) ? 1 : 0,
        asBool(payload?.hasDatasheet ?? payload?.HasDatasheet) ? 1 : 0,
        asString(payload?.description ?? payload?.Description),
        asOptionalText(payload?.markdownNotes ?? payload?.MarkdownNotes),
        asOptionalText(payload?.extractionMethod ?? payload?.ExtractionMethod),
        now,
        now,
      ],
    );

    for (const tag of tags) {
      await db.execute(
        "INSERT OR IGNORE INTO device_tags (device_id, tag) VALUES (?, ?)",
        [id, tag],
      );
    }

    for (const folder of normalizeStringArray(
      payload?.folderNames ?? payload?.FolderNames,
    )) {
      await db.execute(
        "INSERT OR IGNORE INTO device_folders (device_id, name) VALUES (?, ?)",
        [id, folder],
      );
    }

    for (const file of files) {
      await db.execute(
        `INSERT INTO device_files
          (id, device_id, file_name, file_path, file_type, folder_name, is_datasheet, access_token)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          createId("f"),
          id,
          asString(file?.fileName ?? file?.file_name),
          file?.filePath ?? file?.file_path ?? null,
          file?.fileType ?? file?.file_type ?? null,
          file?.folderName ?? file?.folder_name ?? null,
          asBool(file?.isDatasheet ?? file?.is_datasheet) ? 1 : 0,
          file?.accessToken ?? file?.access_token ?? null,
        ],
      );
    }

    for (const link of linksInput) {
      await db.execute(
        `INSERT INTO external_links (id, device_id, title, url)
         VALUES (?, ?, ?, ?)`,
        [
          createId("l"),
          id,
          asString(link?.title ?? link?.Title ?? "Link"),
          asString(link?.url ?? link?.Url),
        ],
      );
    }

    for (const rel of relatedInput) {
      const relatedId = asString(rel?.relatedDeviceId ?? rel?.RelatedDeviceId);
      if (!relatedId) continue;
      await db.execute(
        `INSERT INTO related_devices
          (id, parent_device_id, related_device_id, relationship)
         VALUES (?, ?, ?, ?)`,
        [
          asString(rel?.id) || createId("r"),
          id,
          relatedId,
          asString(rel?.relationship ?? rel?.Relationship) || "Related Device",
        ],
      );
    }

    await db.execute("COMMIT");
  } catch (error) {
    if (began) {
      try {
        await db.execute("ROLLBACK");
      } catch {
        // ignore rollback errors
      }
    }
    throw error;
  }

  await emitDevicesUpdate();
  await emitDeviceUpdated(id);
}

async function updateDevice(payload: AnyRecord) {
  const db = await getDb();
  const id = asString(payload?.id ?? payload?.Id);
  if (!id) return;

  const existingRows = (await db.select(
    "SELECT markdown_notes, extraction_method FROM devices WHERE id = ? LIMIT 1",
    [id],
  )) as Array<{
    markdown_notes: string | null;
    extraction_method: string | null;
  }>;
  const existing = existingRows[0] ?? {
    markdown_notes: null,
    extraction_method: null,
  };

  const hasMarkdown =
    Object.prototype.hasOwnProperty.call(payload, "markdownNotes") ||
    Object.prototype.hasOwnProperty.call(payload, "MarkdownNotes");
  const nextMarkdown = hasMarkdown
    ? asOptionalText(payload?.markdownNotes ?? payload?.MarkdownNotes)
    : existing.markdown_notes;

  const hasExtraction =
    Object.prototype.hasOwnProperty.call(payload, "extractionMethod") ||
    Object.prototype.hasOwnProperty.call(payload, "ExtractionMethod");
  const nextExtraction = hasExtraction
    ? asOptionalText(payload?.extractionMethod ?? payload?.ExtractionMethod)
    : existing.extraction_method;

  const now = nowIso();
  const tags = normalizeStringArray(payload?.tags ?? payload?.Tags);
  const filesInput = Array.isArray(payload?.files ?? payload?.Files)
    ? (payload?.files ?? payload?.Files)
    : [];
  const linksInput = Array.isArray(
    payload?.externalLinks ?? payload?.ExternalLinks,
  )
    ? (payload?.externalLinks ?? payload?.ExternalLinks)
    : [];
  const hasRelated =
    Object.prototype.hasOwnProperty.call(payload, "relatedDevices") ||
    Object.prototype.hasOwnProperty.call(payload, "RelatedDevices");
  const relatedInput =
    hasRelated &&
    Array.isArray(payload?.relatedDevices ?? payload?.RelatedDevices)
      ? (payload?.relatedDevices ?? payload?.RelatedDevices)
      : [];
  const folderNames = normalizeStringArray(
    payload?.folderNames ?? payload?.FolderNames,
  );

  const files = await finalizeAttachments(id, filesInput);

  await db.execute("BEGIN");
  let began = true;
  try {
    await db.execute(
      `UPDATE devices SET
        name = ?,
        manufacturer = ?,
        model_number = ?,
        is_favorite = ?,
        has_datasheet = ?,
        description = ?,
        markdown_notes = ?,
        extraction_method = ?,
        updated_at = ?
       WHERE id = ?`,
      [
        asString(payload?.name ?? payload?.Name),
        asString(payload?.manufacturer ?? payload?.Manufacturer),
        asString(payload?.modelNumber ?? payload?.ModelNumber),
        asBool(payload?.isFavorite ?? payload?.IsFavorite) ? 1 : 0,
        asBool(payload?.hasDatasheet ?? payload?.HasDatasheet) ? 1 : 0,
        asString(payload?.description ?? payload?.Description),
        nextMarkdown,
        nextExtraction,
        now,
        id,
      ],
    );

    await db.execute("DELETE FROM device_tags WHERE device_id = ?", [id]);
    for (const tag of tags) {
      await db.execute(
        "INSERT OR IGNORE INTO device_tags (device_id, tag) VALUES (?, ?)",
        [id, tag],
      );
    }

    await db.execute("DELETE FROM device_folders WHERE device_id = ?", [id]);
    for (const folder of folderNames) {
      await db.execute(
        "INSERT OR IGNORE INTO device_folders (device_id, name) VALUES (?, ?)",
        [id, folder],
      );
    }

    await db.execute("DELETE FROM device_files WHERE device_id = ?", [id]);
    for (const file of files) {
      await db.execute(
        `INSERT INTO device_files
          (id, device_id, file_name, file_path, file_type, folder_name, is_datasheet, access_token)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          createId("f"),
          id,
          asString(file?.fileName ?? file?.file_name),
          file?.filePath ?? file?.file_path ?? null,
          file?.fileType ?? file?.file_type ?? null,
          file?.folderName ?? file?.folder_name ?? null,
          asBool(file?.isDatasheet ?? file?.is_datasheet) ? 1 : 0,
          file?.accessToken ?? file?.access_token ?? null,
        ],
      );
    }

    await db.execute("DELETE FROM external_links WHERE device_id = ?", [id]);
    for (const link of linksInput) {
      await db.execute(
        `INSERT INTO external_links (id, device_id, title, url)
         VALUES (?, ?, ?, ?)`,
        [
          createId("l"),
          id,
          asString(link?.title ?? link?.Title ?? "Link"),
          asString(link?.url ?? link?.Url),
        ],
      );
    }

    if (hasRelated) {
      await db.execute(
        "DELETE FROM related_devices WHERE parent_device_id = ?",
        [id],
      );
      for (const rel of relatedInput) {
        const relatedId = asString(
          rel?.relatedDeviceId ?? rel?.RelatedDeviceId,
        );
        if (!relatedId) continue;
        await db.execute(
          `INSERT INTO related_devices
            (id, parent_device_id, related_device_id, relationship)
           VALUES (?, ?, ?, ?)`,
          [
            asString(rel?.id) || createId("r"),
            id,
            relatedId,
            asString(rel?.relationship ?? rel?.Relationship) ||
              "Related Device",
          ],
        );
      }
    }

    await db.execute("COMMIT");
  } catch (error) {
    if (began) {
      try {
        await db.execute("ROLLBACK");
      } catch {
        // ignore rollback errors
      }
    }
    throw error;
  }

  await emitDevicesUpdate();
  await emitDeviceUpdated(id);
}

async function deleteDevice(payload: AnyRecord) {
  const db = await getDb();
  const id = asString(payload?.id ?? payload?.Id);
  if (!id) return;

  await db.execute("DELETE FROM devices WHERE id = ?", [id]);
  try {
    await invoke("remove_device_attachments_cmd", { device_id: id });
  } catch {
    // ignore attachment cleanup failures
  }

  await emitDevicesUpdate();
  await emitCollectionsUpdate();
}

async function setFavorite(payload: AnyRecord) {
  const db = await getDb();
  const id = asString(payload?.id ?? payload?.Id);
  if (!id) return;
  const isFavorite = asBool(payload?.isFavorite ?? payload?.IsFavorite);
  await db.execute(
    "UPDATE devices SET is_favorite = ?, updated_at = ? WHERE id = ?",
    [isFavorite ? 1 : 0, nowIso(), id],
  );
  await emitDeviceUpdated(id);
}

async function setMarkdownNotes(payload: AnyRecord) {
  const db = await getDb();
  const id = asString(payload?.id ?? payload?.Id);
  if (!id) return;
  await db.execute(
    "UPDATE devices SET markdown_notes = ?, updated_at = ? WHERE id = ?",
    [
      asOptionalText(payload?.markdownNotes ?? payload?.MarkdownNotes),
      nowIso(),
      id,
    ],
  );
  await emitDeviceUpdated(id);
}

async function addRelationship(payload: AnyRecord) {
  const db = await getDb();
  const parentId = asString(payload?.parentDeviceId ?? payload?.ParentDeviceId);
  const relatedId = asString(
    payload?.relatedDeviceId ?? payload?.RelatedDeviceId,
  );
  if (!parentId || !relatedId) return;
  const relationship =
    asString(payload?.relationship ?? payload?.Relationship) ||
    "Related Device";

  const existing = (await db.select(
    "SELECT id FROM related_devices WHERE parent_device_id = ? AND related_device_id = ? LIMIT 1",
    [parentId, relatedId],
  )) as Array<{ id: string }>;

  if (existing[0]?.id) {
    await db.execute(
      "UPDATE related_devices SET relationship = ? WHERE id = ?",
      [relationship, existing[0].id],
    );
  } else {
    await db.execute(
      `INSERT INTO related_devices
        (id, parent_device_id, related_device_id, relationship)
       VALUES (?, ?, ?, ?)`,
      [createId("r"), parentId, relatedId, relationship],
    );
  }

  await emitDeviceUpdated(parentId);
}

async function createCollection(payload: AnyRecord) {
  const db = await getDb();
  const id = createId("c");
  const now = nowIso();
  const name = asString(payload?.name ?? payload?.Name);
  const description = asString(payload?.description ?? payload?.Description);
  await db.execute(
    `INSERT INTO collections (id, name, description, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?)`,
    [id, name, description, now, now],
  );
  await emitCollectionsUpdate();
  await emitCollectionUpdated(id);
}

async function deleteCollection(payload: AnyRecord) {
  const db = await getDb();
  const id = asString(payload?.id ?? payload?.Id);
  if (!id) return;
  await db.execute("DELETE FROM collections WHERE id = ?", [id]);
  await emitCollectionsUpdate();
  emitLocalEvent("collection_deleted", id);
}

async function addDeviceToCollection(payload: AnyRecord) {
  const db = await getDb();
  const collectionId = asString(payload?.collectionId ?? payload?.CollectionId);
  const deviceId = asString(payload?.deviceId ?? payload?.DeviceId);
  if (!collectionId || !deviceId) return;
  await db.execute(
    "INSERT OR IGNORE INTO collection_devices (collection_id, device_id) VALUES (?, ?)",
    [collectionId, deviceId],
  );
  await db.execute("UPDATE collections SET updated_at = ? WHERE id = ?", [
    nowIso(),
    collectionId,
  ]);
  await emitCollectionUpdated(collectionId);
  await emitCollectionMembers(collectionId);
}

async function removeDeviceFromCollection(payload: AnyRecord) {
  const db = await getDb();
  const collectionId = asString(payload?.collectionId ?? payload?.CollectionId);
  const deviceId = asString(payload?.deviceId ?? payload?.DeviceId);
  if (!collectionId || !deviceId) return;
  await db.execute(
    "DELETE FROM collection_devices WHERE collection_id = ? AND device_id = ?",
    [collectionId, deviceId],
  );
  await db.execute("UPDATE collections SET updated_at = ? WHERE id = ?", [
    nowIso(),
    collectionId,
  ]);
  await emitCollectionUpdated(collectionId);
  await emitCollectionMembers(collectionId);
}

async function buildExportBundle(options: AnyRecord) {
  const db = await getDb();
  const includeRelationships = asBool(
    options?.includeRelationships ?? options?.IncludeRelationships,
  );
  const includeNotes = asBool(options?.includeNotes ?? options?.IncludeNotes);
  const includeFiles = asBool(options?.includeFiles ?? options?.IncludeFiles);
  const includeCollections = asBool(
    options?.includeCollections ?? options?.IncludeCollections,
  );

  const deviceIds = Array.isArray(options?.deviceIds ?? options?.DeviceIds)
    ? new Set(options?.deviceIds ?? options?.DeviceIds)
    : null;

  const devices = (await db.select(
    "SELECT * FROM devices ORDER BY name COLLATE NOCASE",
  )) as DbDevice[];

  const selected = deviceIds
    ? devices.filter((d) => deviceIds.has(d.id))
    : devices;

  const deviceIdList = selected.map((d) => d.id);
  const idPlaceholders =
    deviceIdList.length > 0 ? deviceIdList.map(() => "?").join(",") : null;

  const tags = (await db.select(
    idPlaceholders
      ? `SELECT device_id, tag FROM device_tags WHERE device_id IN (${idPlaceholders})`
      : "SELECT device_id, tag FROM device_tags",
    idPlaceholders ? deviceIdList : [],
  )) as Array<{ device_id: string; tag: string }>;
  const tagsById = new Map<string, string[]>();
  tags.forEach((t) => {
    if (!tagsById.has(t.device_id)) tagsById.set(t.device_id, []);
    tagsById.get(t.device_id)!.push(t.tag);
  });

  const files = includeFiles
    ? ((await db.select(
        idPlaceholders
          ? `SELECT * FROM device_files WHERE device_id IN (${idPlaceholders})`
          : "SELECT * FROM device_files",
        idPlaceholders ? deviceIdList : [],
      )) as DbFile[])
    : [];
  const filesById = new Map<string, DbFile[]>();
  files.forEach((f) => {
    if (!filesById.has(f.device_id)) filesById.set(f.device_id, []);
    filesById.get(f.device_id)!.push(f);
  });

  const links = (await db.select(
    idPlaceholders
      ? `SELECT * FROM external_links WHERE device_id IN (${idPlaceholders})`
      : "SELECT * FROM external_links",
    idPlaceholders ? deviceIdList : [],
  )) as DbLink[];
  const linksById = new Map<string, DbLink[]>();
  links.forEach((l) => {
    if (!linksById.has(l.device_id)) linksById.set(l.device_id, []);
    linksById.get(l.device_id)!.push(l);
  });

  const folders = includeFiles
    ? ((await db.select(
        idPlaceholders
          ? `SELECT * FROM device_folders WHERE device_id IN (${idPlaceholders})`
          : "SELECT * FROM device_folders",
        idPlaceholders ? deviceIdList : [],
      )) as DbFolder[])
    : [];
  const foldersById = new Map<string, DbFolder[]>();
  folders.forEach((f) => {
    if (!foldersById.has(f.device_id)) foldersById.set(f.device_id, []);
    foldersById.get(f.device_id)!.push(f);
  });

  const related = includeRelationships
    ? ((await db.select(
        idPlaceholders
          ? `SELECT * FROM related_devices WHERE parent_device_id IN (${idPlaceholders})`
          : "SELECT * FROM related_devices",
        idPlaceholders ? deviceIdList : [],
      )) as DbRelated[])
    : [];
  const relatedById = new Map<string, DbRelated[]>();
  related.forEach((r) => {
    if (!relatedById.has(r.parent_device_id)) {
      relatedById.set(r.parent_device_id, []);
    }
    relatedById.get(r.parent_device_id)!.push(r);
  });

  const exportDevices = selected.map((device) => ({
    id: device.id,
    name: device.name,
    manufacturer: device.manufacturer ?? "",
    modelNumber: device.model_number ?? null,
    tags: tagsById.get(device.id) ?? [],
    isFavorite: Boolean(device.is_favorite),
    hasDatasheet: Boolean(device.has_datasheet),
    description: device.description ?? null,
    files: includeFiles
      ? (filesById.get(device.id) ?? []).map((f) => ({
          id: f.id,
          fileName: f.file_name,
          filePath: f.file_path,
          fileType: f.file_type,
          folderName: f.folder_name,
          isDatasheet: Boolean(f.is_datasheet),
          accessToken: f.access_token ?? null,
        }))
      : [],
    folderNames: includeFiles
      ? (foldersById.get(device.id) ?? []).map((f) => f.name)
      : [],
    externalLinks: (linksById.get(device.id) ?? []).map((l) => ({
      id: l.id,
      title: l.title ?? "Link",
      url: l.url ?? "",
    })),
    markdownNotes: includeNotes ? (device.markdown_notes ?? null) : null,
    relatedDevices: includeRelationships
      ? (relatedById.get(device.id) ?? []).map((r) => ({
          id: r.id,
          parentDeviceId: r.parent_device_id,
          relatedDeviceId: r.related_device_id,
          relationship: r.relationship ?? "Related Device",
        }))
      : [],
    extractionMethod: device.extraction_method ?? null,
    createdAt: device.created_at,
    updatedAt: device.updated_at,
  }));

  const collections = includeCollections
    ? ((await db.select(
        "SELECT * FROM collections ORDER BY name COLLATE NOCASE",
      )) as DbCollection[])
    : [];
  const exportCollections = [];
  if (includeCollections) {
    for (const c of collections) {
      const memberRows = (await db.select(
        "SELECT device_id FROM collection_devices WHERE collection_id = ?",
        [c.id],
      )) as Array<{ device_id: string }>;
      exportCollections.push({
        id: c.id,
        name: c.name,
        description: c.description ?? null,
        deviceIds: memberRows.map((m) => m.device_id),
        createdAt: c.created_at,
        updatedAt: c.updated_at,
      });
    }
  }

  return { devices: exportDevices, collections: exportCollections };
}

async function exportData(payload: AnyRecord) {
  const bundle = await buildExportBundle(payload ?? {});
  const includeFiles = asBool(payload?.includeFiles ?? payload?.IncludeFiles);
  const bundleFiles = asBool(payload?.bundleFiles ?? payload?.BundleFiles);
  const deviceCount = bundle.devices.length;
  const relationshipCount = bundle.devices.reduce(
    (sum, d) => sum + (d.relatedDevices?.length ?? 0),
    0,
  );
  const collectionCount = bundle.collections.length;

  if (bundleFiles && includeFiles) {
    const target = await save({
      title: "Export IoTLocker data",
      filters: [{ name: "IoTLocker Bundle", extensions: ["zip"] }],
    });
    if (!target) {
      emitLocalEvent("transfer_info", { message: "Export cancelled" });
      return;
    }

    const attachmentsDir = normalizePath(await getAttachmentsDir());
    const attachmentsPrefix = attachmentsDir.endsWith("/")
      ? attachmentsDir
      : `${attachmentsDir}/`;

    const files: Record<string, Uint8Array> = {};

    const cloned = JSON.parse(JSON.stringify(bundle));
    const attachmentPaths = new Map<string, string>();

    cloned.devices.forEach((device: any) => {
      (device.files ?? []).forEach((file: any) => {
        if (!file?.filePath) return;
        const normalized = normalizePath(String(file.filePath));
        if (!normalized.startsWith(attachmentsPrefix)) return;
        const rel = normalized.slice(attachmentsPrefix.length);
        const zipPath = `attachments/${rel}`;
        file.filePath = zipPath;
        attachmentPaths.set(zipPath, normalized);
      });
    });

    files["data.json"] = strToU8(JSON.stringify(cloned, null, 2));

    for (const [zipPath, sourcePath] of attachmentPaths) {
      try {
        const data = await readFile(sourcePath);
        files[zipPath] = data;
      } catch {
        // ignore missing files
      }
    }

    const zip = zipSync(files, { level: 6 });
    const outPath = target.toString().endsWith(".zip")
      ? target.toString()
      : `${target}.zip`;
    await writeFile(outPath, zip);

    emitLocalEvent("export_complete", {
      filePath: outPath,
      deviceCount,
      collectionCount,
      relationshipCount,
    });
    return;
  }

  const target = await save({
    title: "Export IoTLocker data",
    filters: [{ name: "IoTLocker JSON", extensions: ["json"] }],
  });
  if (!target) {
    emitLocalEvent("transfer_info", { message: "Export cancelled" });
    return;
  }

  const outPath = target.toString().endsWith(".json")
    ? target.toString()
    : `${target}.json`;
  await writeTextFile(outPath, JSON.stringify(bundle, null, 2));
  emitLocalEvent("export_complete", {
    filePath: outPath,
    deviceCount,
    collectionCount,
    relationshipCount,
  });
}

async function clearDatabase(db: any) {
  await db.execute("DELETE FROM collection_devices");
  await db.execute("DELETE FROM collections");
  await db.execute("DELETE FROM related_devices");
  await db.execute("DELETE FROM external_links");
  await db.execute("DELETE FROM device_files");
  await db.execute("DELETE FROM device_folders");
  await db.execute("DELETE FROM device_tags");
  await db.execute("DELETE FROM devices");
}

async function importData(payload: AnyRecord) {
  const includeRelationships = asBool(
    payload?.includeRelationships ?? payload?.IncludeRelationships,
  );
  const includeNotes = asBool(payload?.includeNotes ?? payload?.IncludeNotes);
  const includeFiles = asBool(payload?.includeFiles ?? payload?.IncludeFiles);
  const includeCollections = asBool(
    payload?.includeCollections ?? payload?.IncludeCollections,
  );
  const bundleFiles = asBool(payload?.bundleFiles ?? payload?.BundleFiles);

  const selection = await open({
    title: "Import IoTLocker data",
    multiple: false,
    filters: bundleFiles
      ? [{ name: "IoTLocker Bundle", extensions: ["zip"] }]
      : [{ name: "IoTLocker JSON", extensions: ["json"] }],
  });
  if (!selection) {
    emitLocalEvent("transfer_info", { message: "Import cancelled" });
    return;
  }
  const path = Array.isArray(selection) ? selection[0] : selection;

  let data: any;
  const rawBytes = await readFile(path);
  const pathLooksZip = String(path).toLowerCase().endsWith(".zip");
  const hasZipSignature =
    rawBytes.length >= 2 && rawBytes[0] === 0x50 && rawBytes[1] === 0x4b;
  const treatAsZip = pathLooksZip || hasZipSignature;

  if (treatAsZip) {
    const entries = unzipSync(rawBytes);
    const jsonEntry = entries["data.json"];
    if (!jsonEntry) {
      throw new Error("Missing data.json in bundle");
    }
    data = JSON.parse(strFromU8(jsonEntry));

    if (bundleFiles && includeFiles) {
      const attachmentsDir = normalizePath(await getAttachmentsDir());
      await mkdir(attachmentsDir, { recursive: true });
      const attachmentsPrefix = attachmentsDir.endsWith("/")
        ? attachmentsDir
        : `${attachmentsDir}/`;

      for (const [name, bytes] of Object.entries(entries)) {
        if (!name.startsWith("attachments/")) continue;
        const rel = name.replace(/^attachments\//, "");
        if (!rel) continue;
        const dest = `${attachmentsPrefix}${rel}`;
        await ensureParentDir(dest);
        await writeFile(dest, bytes as Uint8Array);
      }

      (data.devices ?? []).forEach((device: any) => {
        (device.files ?? []).forEach((file: any) => {
          if (!file?.filePath) return;
          const fp = String(file.filePath);
          if (fp.startsWith("attachments/")) {
            file.filePath = `${attachmentsPrefix}${fp.replace(
              /^attachments\//,
              "",
            )}`;
          }
        });
      });
    }
  } else {
    const text = strFromU8(rawBytes);
    data = JSON.parse(text);
  }

  const devices: any[] = Array.isArray(data?.devices) ? data.devices : [];
  const collections: any[] = Array.isArray(data?.collections)
    ? data.collections
    : [];

  const db = await getDb();
  const importedDeviceIds = new Set<string>();
  await db.execute("BEGIN");
  let began = true;
  try {
    await clearDatabase(db);
    const pendingRelationships: Array<{
      id: string;
      parentDeviceId: string;
      relatedDeviceId: string;
      relationship: string;
    }> = [];

    for (const device of devices) {
      const id = asString(device?.id) || createId("d");
      const createdAt = asString(device?.createdAt) || nowIso();
      const updatedAt = asString(device?.updatedAt) || createdAt;
      importedDeviceIds.add(id);

      await db.execute(
        `INSERT INTO devices
          (id, name, manufacturer, model_number, is_favorite, has_datasheet, description, markdown_notes, extraction_method, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          asString(device?.name),
          asString(device?.manufacturer),
          asString(device?.modelNumber),
          asBool(device?.isFavorite) ? 1 : 0,
          asBool(device?.hasDatasheet) ? 1 : 0,
          asString(device?.description),
          includeNotes ? asString(device?.markdownNotes) : null,
          asString(device?.extractionMethod),
          createdAt,
          updatedAt,
        ],
      );

      for (const tag of normalizeStringArray(device?.tags)) {
        await db.execute(
          "INSERT OR IGNORE INTO device_tags (device_id, tag) VALUES (?, ?)",
          [id, tag],
        );
      }

      if (includeFiles) {
        for (const folder of normalizeStringArray(device?.folderNames)) {
          await db.execute(
            "INSERT OR IGNORE INTO device_folders (device_id, name) VALUES (?, ?)",
            [id, folder],
          );
        }

        const files = Array.isArray(device?.files) ? device.files : [];
        for (const file of files) {
          await db.execute(
            `INSERT INTO device_files
              (id, device_id, file_name, file_path, file_type, folder_name, is_datasheet, access_token)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              asString(file?.id) || createId("f"),
              id,
              asString(file?.fileName ?? file?.file_name),
              file?.filePath ?? null,
              file?.fileType ?? null,
              file?.folderName ?? null,
              asBool(file?.isDatasheet) ? 1 : 0,
              file?.accessToken ?? null,
            ],
          );
        }
      }

      const links = Array.isArray(device?.externalLinks)
        ? device.externalLinks
        : [];
      for (const link of links) {
        await db.execute(
          `INSERT INTO external_links (id, device_id, title, url)
           VALUES (?, ?, ?, ?)`,
          [
            asString(link?.id) || createId("l"),
            id,
            asString(link?.title ?? "Link"),
            asString(link?.url),
          ],
        );
      }

      if (includeRelationships) {
        const rels = Array.isArray(device?.relatedDevices)
          ? device.relatedDevices
          : [];
        for (const rel of rels) {
          const relatedDeviceId = asString(
            rel?.relatedDeviceId ?? rel?.related_device_id,
          );
          if (!relatedDeviceId) continue;
          pendingRelationships.push({
            id: asString(rel?.id) || createId("r"),
            parentDeviceId: id,
            relatedDeviceId,
            relationship: asString(rel?.relationship) || "Related Device",
          });
        }
      }
    }

    if (includeRelationships) {
      for (const rel of pendingRelationships) {
        if (
          !importedDeviceIds.has(rel.parentDeviceId) ||
          !importedDeviceIds.has(rel.relatedDeviceId)
        ) {
          continue;
        }
        await db.execute(
          `INSERT INTO related_devices
            (id, parent_device_id, related_device_id, relationship)
           VALUES (?, ?, ?, ?)`,
          [
            rel.id,
            rel.parentDeviceId,
            rel.relatedDeviceId,
            rel.relationship,
          ],
        );
      }
    }

    if (includeCollections) {
      for (const collection of collections) {
        const id = asString(collection?.id) || createId("c");
        const createdAt = asString(collection?.createdAt) || nowIso();
        const updatedAt = asString(collection?.updatedAt) || createdAt;
        await db.execute(
          `INSERT INTO collections (id, name, description, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?)`,
          [
            id,
            asString(collection?.name),
            asString(collection?.description),
            createdAt,
            updatedAt,
          ],
        );
        const deviceIds = normalizeStringArray(
          collection?.deviceIds ?? collection?.device_ids,
        );
        for (const deviceId of deviceIds) {
          if (!importedDeviceIds.has(deviceId)) continue;
          await db.execute(
            "INSERT OR IGNORE INTO collection_devices (collection_id, device_id) VALUES (?, ?)",
            [id, deviceId],
          );
        }
      }
    }

    await db.execute("COMMIT");
  } catch (error) {
    if (began) {
      try {
        await db.execute("ROLLBACK");
      } catch {
        // ignore rollback errors
      }
    }
    throw error;
  }

  const relationshipCount = includeRelationships
    ? devices.reduce((sum, d) => {
        const parentId = asString(d?.id);
        if (!parentId || !importedDeviceIds.has(parentId)) return sum;
        const rels = Array.isArray(d?.relatedDevices) ? d.relatedDevices : [];
        return (
          sum +
          rels.filter((rel: any) =>
            importedDeviceIds.has(
              asString(rel?.relatedDeviceId ?? rel?.related_device_id),
            ),
          ).length
        );
      }, 0)
    : 0;
  const collectionCount = includeCollections ? collections.length : 0;

  await emitDevicesUpdate();
  await emitCollectionsUpdate();

  emitLocalEvent("import_complete", {
    deviceCount: devices.length,
    collectionCount,
    relationshipCount,
  });
}

export function isLocalCommand(kind: string): boolean {
  return LOCAL_COMMANDS.has(kind);
}

export async function handleCommand(kind: string, payload?: AnyRecord) {
  return enqueueOp(async () => {
    switch (kind) {
      case "request_devices":
        await emitDevicesUpdate();
        return;
      case "request_device": {
        const id = asString(payload?.id ?? payload?.Id);
        if (id) await emitDeviceDetails(id);
        return;
      }
      case "request_collections":
        await emitCollectionsUpdate();
        return;
      case "request_collection_members": {
        const id = asString(payload?.collectionId ?? payload?.CollectionId);
        if (id) await emitCollectionMembers(id);
        return;
      }
      case "add_device":
        await addDevice(payload ?? {});
        return;
      case "update_device":
        await updateDevice(payload ?? {});
        return;
      case "delete_device":
        await deleteDevice(payload ?? {});
        return;
      case "set_favorite":
        await setFavorite(payload ?? {});
        return;
      case "set_markdown_notes":
        await setMarkdownNotes(payload ?? {});
        return;
      case "add_relationship":
        await addRelationship(payload ?? {});
        return;
      case "create_collection":
        await createCollection(payload ?? {});
        return;
      case "delete_collection":
        await deleteCollection(payload ?? {});
        return;
      case "add_device_to_collection":
        await addDeviceToCollection(payload ?? {});
        return;
      case "remove_device_from_collection":
        await removeDeviceFromCollection(payload ?? {});
        return;
      case "export_data":
        try {
          await exportData(payload ?? {});
        } catch (error: any) {
          emitLocalEvent("export_failed", {
            message: String(error?.message ?? error ?? "Export failed"),
          });
        }
        return;
      case "import_data":
        try {
          await importData(payload ?? {});
        } catch (error: any) {
          emitLocalEvent("import_failed", {
            message: String(error?.message ?? error ?? "Import failed"),
          });
        }
        return;
      default:
        return;
    }
  });
}
