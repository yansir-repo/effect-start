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
  THEMES.find((theme) => theme === value) ?? "system";

/**
 * Runs in `<head>` before the body paints, so the first frame already has the
 * stored theme. SSR renders `data-theme="system"`, which this overwrites. It
 * is `parse` in inline form, over the same `THEMES`.
 */
export const themeBootScript = `document.documentElement.dataset.theme=(function(v){return ${JSON.stringify(THEMES)}.indexOf(v)>=0?v:"system"})(localStorage.getItem("${KEY}"))`;

/**
 * A theme option (`data-theme-option`) is chosen when `<html data-theme>`
 * holds its value: a selector over `THEMES`, so the stylesheet and the boot
 * script agree on the set (the `on` condition in `panda.config.ts`).
 */
export const chosenThemeOption = THEMES.map(
  (theme) => `[data-theme=${theme}] [data-theme-option=${theme}]`,
).join(", ");

export const currentTheme = (): Theme => parse(document.documentElement.dataset.theme);

/** The attribute is the state: subscribers hear every change to it. */
export const subscribeTheme = (onChange: () => void): (() => void) => {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributeFilter: ["data-theme"] });
  return () => observer.disconnect();
};

export const setTheme = (theme: Theme): void => {
  document.documentElement.dataset.theme = theme;
  localStorage.setItem(KEY, theme);
};
