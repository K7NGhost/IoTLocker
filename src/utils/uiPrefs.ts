export type ThemePreference = "light" | "dark";

const THEME_KEY = "iotlocker.ui.theme";

export function loadThemePreference(): ThemePreference | null {
  try {
    const value = window.localStorage.getItem(THEME_KEY);
    return value === "dark" || value === "light" ? value : null;
  } catch {
    return null;
  }
}

export function saveThemePreference(theme: ThemePreference) {
  try {
    window.localStorage.setItem(THEME_KEY, theme);
  } catch {
    // ignore
  }
}

export function applyThemePreference(theme: ThemePreference) {
  if (theme === "dark") {
    document.documentElement.classList.add("dark");
  } else {
    document.documentElement.classList.remove("dark");
  }
}
