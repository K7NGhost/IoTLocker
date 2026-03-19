import Database from "@tauri-apps/plugin-sql";
import { appDataDir, join } from "@tauri-apps/api/path";
import { mkdir } from "@tauri-apps/plugin-fs";

let dbPromise: Promise<Database> | null = null;

async function getDataRoot(): Promise<string> {
  const base = await appDataDir();
  const root = await join(base, "iotlocker");
  await mkdir(root, { recursive: true });
  return root;
}

export async function getAttachmentsDir(): Promise<string> {
  const root = await getDataRoot();
  return join(root, "attachments");
}

async function getDbPath(): Promise<string> {
  const root = await getDataRoot();
  return join(root, "iotlocker.db");
}

async function migrate(db: Database) {
  await db.execute("PRAGMA foreign_keys = ON");
  await db.execute("PRAGMA journal_mode = WAL");
  await db.execute("PRAGMA busy_timeout = 5000");

  await db.execute(`
    CREATE TABLE IF NOT EXISTS devices (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      manufacturer TEXT,
      model_number TEXT,
      is_favorite INTEGER NOT NULL DEFAULT 0,
      has_datasheet INTEGER NOT NULL DEFAULT 0,
      description TEXT,
      markdown_notes TEXT,
      extraction_method TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);

  await db.execute(`
    CREATE TABLE IF NOT EXISTS device_tags (
      device_id TEXT NOT NULL,
      tag TEXT NOT NULL,
      PRIMARY KEY (device_id, tag),
      FOREIGN KEY (device_id) REFERENCES devices(id) ON DELETE CASCADE
    )
  `);

  await db.execute(`
    CREATE TABLE IF NOT EXISTS device_folders (
      device_id TEXT NOT NULL,
      name TEXT NOT NULL,
      PRIMARY KEY (device_id, name),
      FOREIGN KEY (device_id) REFERENCES devices(id) ON DELETE CASCADE
    )
  `);

  await db.execute(`
    CREATE TABLE IF NOT EXISTS device_files (
      id TEXT PRIMARY KEY,
      device_id TEXT NOT NULL,
      file_name TEXT NOT NULL,
      file_path TEXT,
      file_type TEXT,
      folder_name TEXT,
      is_datasheet INTEGER NOT NULL DEFAULT 0,
      access_token TEXT,
      FOREIGN KEY (device_id) REFERENCES devices(id) ON DELETE CASCADE
    )
  `);

  await db.execute(`
    CREATE TABLE IF NOT EXISTS external_links (
      id TEXT PRIMARY KEY,
      device_id TEXT NOT NULL,
      title TEXT,
      url TEXT,
      FOREIGN KEY (device_id) REFERENCES devices(id) ON DELETE CASCADE
    )
  `);

  await db.execute(`
    CREATE TABLE IF NOT EXISTS related_devices (
      id TEXT PRIMARY KEY,
      parent_device_id TEXT NOT NULL,
      related_device_id TEXT NOT NULL,
      relationship TEXT,
      FOREIGN KEY (parent_device_id) REFERENCES devices(id) ON DELETE CASCADE,
      FOREIGN KEY (related_device_id) REFERENCES devices(id) ON DELETE CASCADE
    )
  `);

  await db.execute(`
    CREATE TABLE IF NOT EXISTS collections (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);

  await db.execute(`
    CREATE TABLE IF NOT EXISTS collection_devices (
      collection_id TEXT NOT NULL,
      device_id TEXT NOT NULL,
      PRIMARY KEY (collection_id, device_id),
      FOREIGN KEY (collection_id) REFERENCES collections(id) ON DELETE CASCADE,
      FOREIGN KEY (device_id) REFERENCES devices(id) ON DELETE CASCADE
    )
  `);
}

export async function getDb(): Promise<Database> {
  if (!dbPromise) {
    dbPromise = (async () => {
      const path = await getDbPath();
      const db = await Database.load(`sqlite:${path}`);
      await migrate(db);
      return db;
    })();
  }
  return dbPromise;
}
