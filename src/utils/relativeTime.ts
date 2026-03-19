export function formatTimeAgo(
  input: string | number | Date | null | undefined
) {
  if (input === null || input === undefined) return "";

  let date: Date;
  if (input instanceof Date) {
    date = input;
  } else if (typeof input === "number") {
    date = new Date(input);
  } else {
    // Accept ISO strings or YYYY-MM-DD.
    const parsed = new Date(input);
    if (Number.isNaN(parsed.getTime())) return String(input);
    date = parsed;
  }

  const now = Date.now();
  const then = date.getTime();
  if (Number.isNaN(then)) return "";

  const diffMs = now - then;
  const diffSec = Math.floor(diffMs / 1000);

  // Future/clock skew
  if (diffSec < 0) return "Just now";
  if (diffSec < 10) return "Just now";
  if (diffSec < 60) return `${diffSec}s ago`;

  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;

  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;

  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d ago`;

  const diffWeek = Math.floor(diffDay / 7);
  if (diffWeek < 5) return `${diffWeek}w ago`;

  // Fall back to a readable date.
  return date.toLocaleDateString();
}

export function formatShortDate(
  input: string | number | Date | null | undefined
) {
  if (input === null || input === undefined) return "";

  let date: Date;
  if (input instanceof Date) {
    date = input;
  } else if (typeof input === "number") {
    date = new Date(input);
  } else {
    const parsed = new Date(input);
    if (Number.isNaN(parsed.getTime())) return String(input);
    date = parsed;
  }

  if (Number.isNaN(date.getTime())) return "";

  return new Intl.DateTimeFormat("en-US", {
    month: "2-digit",
    day: "2-digit",
    year: "2-digit",
  }).format(date);
}
