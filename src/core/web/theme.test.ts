import { runInNewContext } from "node:vm";
import { describe, expect, it } from "@effect/vitest";
import { THEMES, themeBootScript } from "./theme.ts";

/** Runs the inline boot script against a stored value and returns the theme it sets. */
const boot = (stored: string | null): string | undefined => {
  const html = { dataset: {} as Record<string, string> };
  runInNewContext(themeBootScript, {
    document: { documentElement: html },
    localStorage: { getItem: () => stored },
  });
  return html.dataset["theme"];
};

describe("themeBootScript", () => {
  it("keeps every stored theme and maps anything else to system", () => {
    for (const theme of THEMES) expect(boot(theme)).toBe(theme);
    for (const other of [null, "", "Dark", "sepia", "light "]) expect(boot(other)).toBe("system");
  });
});
