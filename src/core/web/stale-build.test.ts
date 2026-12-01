import { runInNewContext } from "node:vm";
import { describe, expect, it } from "@effect/vitest";
import { staleAssetScript } from "./stale-build.ts";

type Answer = number | "aborted";

/**
 * A tab with the guard installed. `answer` is what the server says to the
 * guard's HEAD for a file (a status, or the request aborted because the page
 * is unloading). The guard's `fetch(...).then(...)` runs one microtask after
 * the failure, so `then` reads the outcome after it.
 */
const tab = (answer: (url: string) => Answer) => {
  const store = new Map<string, string>();
  const listeners = new Map<
    string,
    (event: {
      readonly target?: unknown;
      readonly message?: string;
      readonly filename?: string;
    }) => void
  >();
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
  const heads: Array<string> = [];
  runInNewContext(staleAssetScript, {
    window,
    location,
    URL,
    addEventListener: (type: string, handler: Parameters<typeof listeners.set>[1]) =>
      listeners.set(type, handler),
    requestAnimationFrame: (frame: () => void) => frame(),
    fetch: (url: string, init: { readonly method: string }) => {
      heads.push(`${init.method} ${url}`);
      const reply = answer(url);
      return reply === "aborted"
        ? Promise.reject(new Error("aborted"))
        : Promise.resolve({ status: reply });
    },
  });
  const settled = () => Promise.resolve().then(() => Promise.resolve());
  return {
    fail: (target: unknown) => {
      listeners.get("error")?.({ target });
      return settled();
    },
    leave: () => listeners.get("beforeunload")?.({}),
    // WebKit: a module script that fails to load is an ErrorEvent on window.
    failWindow: (message: string, filename: string) => {
      listeners.get("error")?.({ target: {}, message, filename });
      return settled();
    },
    reloads: () => reloads,
    heads: () => heads,
  };
};

const script = (src: string) => ({ tagName: "SCRIPT", src });
const OLD = "https://app.example/assets/tasks-old.js";

describe("staleAssetScript", () => {
  it("reloads once for a file the server no longer has, never in a loop", () => {
    const page = tab(() => 404);
    return page
      .fail(script(OLD))
      .then(() => expect(page.reloads()).toBe(1))
      .then(() => page.fail(script(OLD)))
      .then(() => expect(page.reloads(), "the same file again: no second reload").toBe(1))
      .then(() => page.fail({ tagName: "LINK", href: "/assets/app-new.css" }))
      .then(() => expect(page.reloads(), "a different file is a new situation").toBe(2))
      .then(() => expect(page.heads()[0]).toBe(`HEAD ${OLD}`));
  });

  it("does not reload for a load the server can serve, or an abort while leaving", () => {
    const served = tab(() => 200);
    const leaving = tab(() => "aborted");
    return served
      .fail(script(OLD))
      .then(() => leaving.fail(script(OLD)))
      .then(() => {
        expect(served.reloads(), "the file exists: the failure was the load, not the build").toBe(
          0,
        );
        expect(leaving.reloads(), "the page is unloading").toBe(0);
      });
  });

  it("asks nothing once the page is leaving (the request would be cancelled too)", () => {
    const page = tab(() => 404);
    page.leave();
    return page.fail(script(OLD)).then(() => {
      expect(page.heads()).toEqual([]);
      expect(page.reloads()).toBe(0);
    });
  });

  it("reads WebKit's window-level module load failure the same way", () => {
    const page = tab(() => 404);
    return page
      .failWindow("TypeError: Importing a module script failed.", OLD)
      .then(() => expect(page.reloads()).toBe(1))
      .then(() =>
        page.failWindow("TypeError: undefined is not an object", "https://app.example/assets/x.js"),
      )
      .then(() => expect(page.reloads(), "a runtime error is not a load failure").toBe(1));
  });

  it("ignores other origins and other elements without asking the server", () => {
    const page = tab(() => 404);
    return page
      .fail(script("https://cdn.other.example/x.js"))
      .then(() => page.fail({ tagName: "IMG", src: "/assets/logo.png" }))
      .then(() => page.fail(undefined))
      .then(() => {
        expect(page.reloads()).toBe(0);
        expect(page.heads()).toEqual([]);
      });
  });
});
