/** Light / dark appearance. Saved in a cookie so the server draws the page in the right colours (no flash). */
export const THEME_COOKIE = "itk-theme";
export const THEMES = ["light", "dark", "system"] as const;
export type Theme = (typeof THEMES)[number];

export function parseTheme(value: string | undefined | null): Theme {
  return THEMES.includes(value as Theme) ? (value as Theme) : "light";
}

/** Browser only: apply and remember a theme. */
export function applyTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  document.cookie = `${THEME_COOKIE}=${theme}; path=/; max-age=${60 * 60 * 24 * 365 * 2}; samesite=lax`;
  window.dispatchEvent(new CustomEvent("itk-theme", { detail: theme }));
}

export function currentTheme(): Theme {
  return parseTheme(
    typeof document === "undefined"
      ? null
      : document.documentElement.dataset.theme,
  );
}
