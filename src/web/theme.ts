/**
 * The theme preference is one value, `light | dark | system`, stored in
 * `localStorage` and mirrored on `<html data-theme>`. CSS derives everything
 * from that attribute (`src/app.css`): `system` follows the OS through
 * `prefers-color-scheme`, so no script runs when the OS theme changes.
 */
export type Theme = "light" | "dark" | "system";

export const THEMES: ReadonlyArray<Theme> = ["light", "dark", "system"];

const KEY = "theme";

const parse = (value: string | null | undefined): Theme =>
  value === "light" || value === "dark" ? value : "system";

/**
 * Runs in `<head>` before the body paints, so the first frame already has the
 * stored theme. SSR renders `data-theme="system"`, which this overwrites.
 */
export const themeBootScript = `document.documentElement.dataset.theme=(function(v){return v==="light"||v==="dark"?v:"system"})(localStorage.getItem("${KEY}"))`;

export const currentTheme = (): Theme =>
  typeof document === "undefined" ? "system" : parse(document.documentElement.dataset.theme);

export const setTheme = (theme: Theme): void => {
  document.documentElement.dataset.theme = theme;
  localStorage.setItem(KEY, theme);
};
