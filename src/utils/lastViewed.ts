const STORAGE_KEY = "iotlocker.lastViewedById.v1";

type LastViewedMap = Record<string, number>;

function safeParse(json: string | null): LastViewedMap {
  if (!json) return {};
  try {
    const raw = JSON.parse(json) as unknown;
    if (!raw || typeof raw !== "object") return {};

    const map: LastViewedMap = {};
    for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
      if (typeof key !== "string" || key.trim().length === 0) continue;
      const n = typeof value === "number" ? value : Number(value);
      if (!Number.isFinite(n)) continue;
      map[key] = n;
    }
    return map;
  } catch {
    return {};
  }
}

export function getLastViewedById(): LastViewedMap {
  if (typeof window === "undefined") return {};
  try {
    return safeParse(window.localStorage.getItem(STORAGE_KEY));
  } catch {
    return {};
  }
}

export function recordLastViewed(deviceKey: string) {
  const key = (deviceKey ?? "").toString().trim();
  if (!key) return;
  if (typeof window === "undefined") return;

  try {
    const existing = getLastViewedById();
    existing[key] = Date.now();

    // Trim to the most recent 50 entries to avoid unbounded growth.
    const entries = Object.entries(existing)
      .filter(([, v]) => Number.isFinite(v))
      .sort((a, b) => b[1] - a[1])
      .slice(0, 50);

    const trimmed: LastViewedMap = {};
    for (const [k, v] of entries) trimmed[k] = v;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // ignore storage errors
  }
}
