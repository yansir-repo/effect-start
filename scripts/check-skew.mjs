#!/usr/bin/env node
/**
 * The previous release must keep working on the schema this commit's
 * migrations produce (docs/adr/0009-two-builds-coexist.md). A deploy applies
 * the migrations first and then propagates the new code over minutes, so the
 * old code runs on the new schema; a migration that drops, renames or
 * tightens what the old code uses breaks production in that window.
 *
 * The previous release is what `origin/main` points at (before a push), or
 * `HEAD^1` when HEAD already is `origin/main` (CI after the push), or
 * `CHECK_SKEW_BASE` when given. If no file
 * under `migrations/` changed since then, the old build already runs on this
 * schema and there is nothing to prove. Otherwise that commit is checked out
 * in a temporary worktree, installed and built, and its own `worker-smoke.mjs`
 * runs with this commit's migrations (`EFFECT_START_MIGRATIONS_DIR`).
 *
 * Needs full git history (CI: `fetch-depth: 0`). Not part of `ci`: it builds a
 * second tree, and the deploy pipeline runs it explicitly.
 */
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
const fail = (message) => {
  console.error(`check-skew: ${message}`);
  process.exit(1);
};

const head = git("rev-parse", "HEAD");
const main = spawnSync("git", ["rev-parse", "--verify", "-q", "origin/main"], {
  cwd: root,
  encoding: "utf8",
});
if (main.status !== 0) fail("no origin/main; fetch it (CI: actions/checkout with fetch-depth: 0)");
// CHECK_SKEW_BASE names the previous release explicitly (a manual check).
const base =
  process.env.CHECK_SKEW_BASE !== undefined
    ? git("rev-parse", process.env.CHECK_SKEW_BASE)
    : main.stdout.trim() === head
      ? git("rev-parse", "HEAD^1")
      : git("merge-base", "HEAD", "origin/main");

const changed = git("diff", "--name-only", base, head, "--", "migrations/")
  .split("\n")
  .filter((file) => file.endsWith(".sql") && !file.startsWith("migrations/seed/"));
if (changed.length === 0) {
  console.log(
    `check-skew: no migration since ${base.slice(0, 7)}; the previous build already runs on this schema`,
  );
  process.exit(0);
}
console.log(
  `check-skew: ${changed.join(", ")} since ${base.slice(0, 7)}; booting that build on the new schema`,
);

const baseBuiltWorker = spawnSync("git", ["show", `${base}:scripts/built-worker.mjs`], {
  cwd: root,
  encoding: "utf8",
});
if (
  baseBuiltWorker.status !== 0 ||
  !baseBuiltWorker.stdout.includes("EFFECT_START_MIGRATIONS_DIR")
) {
  fail(
    `${base.slice(0, 7)} predates this check (its smoke cannot take other migrations); ` +
      "verify by hand that the previous release works on the new schema, then release once without migrations",
  );
}

const tree = fs.mkdtempSync(path.join(os.tmpdir(), "effect-start-skew-"));
const run = (command, args, options = {}) => {
  const result = spawnSync(command, args, { stdio: "inherit", ...options });
  if (result.status !== 0) throw new Error(`${command} ${args.join(" ")} exited ${result.status}`);
};
const cleanup = () => {
  spawnSync("git", ["worktree", "remove", "--force", tree], { cwd: root });
  fs.rmSync(tree, { recursive: true, force: true });
};
try {
  run("git", ["worktree", "add", "--detach", tree, base], { cwd: root });
  run("pnpm", ["install", "--frozen-lockfile", "--prefer-offline"], { cwd: tree });
  run("pnpm", ["exec", "vp", "build"], { cwd: tree });
  run("node", ["scripts/worker-smoke.mjs"], {
    cwd: tree,
    // The previous release's own build, never this commit's snapshot.
    env: Object.fromEntries(
      Object.entries({
        ...process.env,
        EFFECT_START_MIGRATIONS_DIR: path.join(root, "migrations"),
      }).filter(([key]) => key !== "EFFECT_START_OUTPUT"),
    ),
  });
  console.log(`check-skew: ${base.slice(0, 7)} passes its smoke on this commit's schema`);
} catch (error) {
  cleanup();
  fail(`the previous release fails on the new schema: ${error.message}`);
}
cleanup();
