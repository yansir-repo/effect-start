import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Every workaround of an upstream defect is one entry in `upstream-ledger.json`
 * (docs/adr/0013-think-chat-agent.md): what it works around, its ticket and the
 * condition that deletes it. An entry whose fix the installed version already
 * ships fails here, so an upgrade cannot keep a workaround it no longer needs.
 */

interface Entry {
  readonly id: string;
  readonly files: ReadonlyArray<string>;
  readonly what: string;
  readonly status: "reported" | "fixed-upstream";
  readonly upstream: ReadonlyArray<string>;
  readonly fixedIn?: { readonly package: string; readonly version: string };
  readonly removeWhen: string;
}

const { entries } = JSON.parse(readFileSync("upstream-ledger.json", "utf8")) as {
  readonly entries: ReadonlyArray<Entry>;
};

const TICKET = /^https:\/\/github\.com\/cloudflare\/[a-z-]+\/(issues|pull)\/\d+$/;

const installed = (name: string): string =>
  (JSON.parse(readFileSync(`node_modules/${name}/package.json`, "utf8")) as { version: string })
    .version;

const atLeast = (version: string, floor: string): boolean => {
  const a = version.split(".").map(Number);
  const b = floor.split(".").map(Number);
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return (a[i] ?? 0) > (b[i] ?? 0);
  return true;
};

describe("upstream-ledger.json", () => {
  it("names each entry once", () => {
    expect(new Set(entries.map((entry) => entry.id)).size).toBe(entries.length);
  });

  for (const entry of entries)
    it(`${entry.id}: its files exist, its ticket is real, and it says how it ends`, () => {
      for (const file of entry.files) expect(existsSync(file), file).toBe(true);
      expect(entry.upstream.length).toBeGreaterThan(0);
      for (const url of entry.upstream) expect(url).toMatch(TICKET);
      expect(entry.removeWhen.length).toBeGreaterThan(0);
      if (entry.status === "fixed-upstream") expect(entry.fixedIn).toBeDefined();
    });

  for (const entry of entries.filter((candidate) => candidate.fixedIn !== undefined))
    it(`${entry.id}: the installed version does not already ship its fix`, () => {
      const { package: name, version } = entry.fixedIn!;
      expect(
        atLeast(installed(name), version),
        `${name}@${installed(name)} ships the fix (${version}): remove ${entry.id}`,
      ).toBe(false);
    });
});
