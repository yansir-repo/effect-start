import { runInNewContext } from "node:vm";
import { describe, expect, it } from "@effect/vitest";
import { staleAssetScript } from "./stale-build.ts";

/** A tab: the script installed, an element failing to load, the reloads it caused. */
const tab = () => {
  const store = new Map<string, string>();
  let listener: ((event: { readonly target: unknown }) => void) | undefined;
  let reloads = 0;
  const location = {
    href: "https://app.example/",
    origin: "https://app.example",
    reload: () => (reloads += 1),
  };
  const window = {
    location,
    sessionStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
    },
  };
  runInNewContext(staleAssetScript, {
    window,
    location,
    URL,
    addEventListener: (_: string, handler: typeof listener) => (listener = handler),
  });
  return {
    fail: (target: unknown) => listener?.({ target }),
    reloads: () => reloads,
  };
};

const script = (src: string) => ({ tagName: "SCRIPT", src });

describe("staleAssetScript", () => {
  it("reloads once per failing file, never in a loop", () => {
    const page = tab();
    page.fail(script("https://app.example/assets/tasks-old.js"));
    expect(page.reloads()).toBe(1);
    // The reload landed on the same build again: the same file fails again.
    page.fail(script("https://app.example/assets/tasks-old.js"));
    expect(page.reloads()).toBe(1);
    // A different file of a newer document is a new situation.
    page.fail({ tagName: "LINK", href: "/assets/app-new.css" });
    expect(page.reloads()).toBe(2);
  });

  it("ignores other origins and other elements", () => {
    const page = tab();
    page.fail(script("https://cdn.other.example/x.js"));
    page.fail({ tagName: "IMG", src: "/assets/logo.png" });
    page.fail(undefined);
    expect(page.reloads()).toBe(0);
  });
});
