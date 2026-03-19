import { getIconImage } from "./iconImages";

const ICON_TAG_PREFIX = "__icon:";

export function getIconKeyFromTags(tags: unknown): string | null {
  if (!Array.isArray(tags)) return null;
  for (const tag of tags) {
    if (typeof tag !== "string") continue;
    if (!tag.startsWith(ICON_TAG_PREFIX)) continue;
    const key = tag.slice(ICON_TAG_PREFIX.length).trim();
    if (key) return key;
  }
  return null;
}

export function withIconTag(
  tags: string[],
  iconKey: string | null | undefined
): string[] {
  const cleaned = tags.filter((t) => !t.startsWith(ICON_TAG_PREFIX));
  const key = (iconKey ?? "").trim();
  if (!key) return cleaned;
  return [...cleaned, `${ICON_TAG_PREFIX}${key}`];
}

export function getDeviceImage(tags: unknown): string {
  const key = getIconKeyFromTags(tags);
  return getIconImage(key || "Sensors");
}

export function filterDisplayTags(tags: unknown): string[] {
  if (!Array.isArray(tags)) return [];
  return tags
    .filter((t): t is string => typeof t === "string")
    .filter((t) => !t.startsWith(ICON_TAG_PREFIX));
}
