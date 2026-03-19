export type TagColor = {
  lightBorder: string;
  lightBg: string;
  lightText: string;
  darkBg: string;
  darkText: string;
  darkBorder: string;
};

const TAG_COLORS: TagColor[] = [
  {
    lightBorder: "border-blue-500",
    lightBg: "bg-neutral-50",
    lightText: "text-neutral-900",
    darkBg: "dark:bg-blue-900/40",
    darkText: "dark:text-blue-200",
    darkBorder: "dark:border-blue-400",
  },
  {
    lightBorder: "border-indigo-500",
    lightBg: "bg-neutral-50",
    lightText: "text-neutral-900",
    darkBg: "dark:bg-indigo-900/40",
    darkText: "dark:text-indigo-200",
    darkBorder: "dark:border-indigo-400",
  },
  {
    lightBorder: "border-purple-500",
    lightBg: "bg-neutral-50",
    lightText: "text-neutral-900",
    darkBg: "dark:bg-purple-900/40",
    darkText: "dark:text-purple-200",
    darkBorder: "dark:border-purple-400",
  },
  {
    lightBorder: "border-pink-500",
    lightBg: "bg-neutral-50",
    lightText: "text-neutral-900",
    darkBg: "dark:bg-pink-900/40",
    darkText: "dark:text-pink-200",
    darkBorder: "dark:border-pink-400",
  },
  {
    lightBorder: "border-amber-500",
    lightBg: "bg-neutral-50",
    lightText: "text-neutral-900",
    darkBg: "dark:bg-amber-900/40",
    darkText: "dark:text-amber-200",
    darkBorder: "dark:border-amber-400",
  },
  {
    lightBorder: "border-red-500",
    lightBg: "bg-neutral-50",
    lightText: "text-neutral-900",
    darkBg: "dark:bg-red-900/40",
    darkText: "dark:text-red-200",
    darkBorder: "dark:border-red-400",
  },
  {
    lightBorder: "border-emerald-500",
    lightBg: "bg-neutral-50",
    lightText: "text-neutral-900",
    darkBg: "dark:bg-emerald-900/40",
    darkText: "dark:text-emerald-200",
    darkBorder: "dark:border-emerald-400",
  },
  {
    lightBorder: "border-cyan-500",
    lightBg: "bg-neutral-50",
    lightText: "text-neutral-900",
    darkBg: "dark:bg-cyan-900/40",
    darkText: "dark:text-cyan-200",
    darkBorder: "dark:border-cyan-400",
  },
];

function hash32(input: string): number {
  let hash = 0;
  for (let i = 0; i < input.length; i++) {
    hash = input.charCodeAt(i) + ((hash << 5) - hash);
  }
  return hash | 0;
}

export const getTagColor = (tag: string, seed?: string | number): TagColor => {
  const key = seed === undefined ? tag : `${tag}|${seed}`;
  const hash = hash32(key);
  return TAG_COLORS[Math.abs(hash) % TAG_COLORS.length];
};

// Picks colors that are distinct within a single list (until the palette runs out).
export const getDistinctTagColors = (
  tags: string[]
): Record<string, TagColor> => {
  const used = new Set<number>();
  const result: Record<string, TagColor> = {};

  for (const tag of tags) {
    if (result[tag]) continue;

    const base = Math.abs(hash32(tag)) % TAG_COLORS.length;
    let pick = base;
    for (let attempts = 0; attempts < TAG_COLORS.length; attempts++) {
      if (!used.has(pick)) break;
      pick = (pick + 1) % TAG_COLORS.length;
    }

    used.add(pick);
    result[tag] = TAG_COLORS[pick];
  }

  return result;
};
