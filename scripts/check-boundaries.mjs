/**
 * Source-level policy gate: where Effect programs are run, where server
 * functions are declared, and the UI rules from AGENTS.md that would otherwise
 * be prose (one validator, one token set, one class merger).
 *
 * "Server-only code stays out of the browser" is not checked here: a regex
 * over sources cannot see re-exports or dynamic imports. `vite.config.ts`
 * checks it on the client bundle's real module graph during `vp run build`.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = path.join(root, "src");

const walk = (dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(file) : [file];
  });

const files = walk(src).filter((file) => /\.(ts|tsx)$/.test(file));
const relative = (file) => path.relative(root, file).split(path.sep).join("/");

const rules = [
  {
    name: "createServerFn only in the SSR preload stub",
    pattern: /\bcreateServerFn\s*\(/g,
    allowed: new Set(["src/server/tasks-fn.ts"]),
  },
  {
    // Every runner: runPromise, runPromiseExit, runSync, runSyncExit, runFork, …
    name: "Effect.run* only in declared executable edges",
    pattern: /\bEffect\.run\w*|\bimport\s*\{[^}]*\brun\w*[^}]*\}\s*from\s*["']effect\/Effect["']/g,
    allowed: new Set(["src/server/runtime.ts"]),
  },
  {
    name: "no zod: src/shared/tasks.ts (Effect Schema) is the only validator",
    pattern: /from\s+["']zod(?:\/[^"']*)?["']/g,
    allowed: new Set(),
  },
  {
    name: "no literal colors in components: use the tokens in src/app.css",
    pattern: /#[0-9a-fA-F]{3,8}\b|\b(?:rgb|hsl|oklch)a?\(/g,
    allowed: new Set(),
  },
  {
    name: "classes merge only through cn() (src/lib/utils.ts)",
    pattern: /\b(?:twMerge|clsx)\s*\(|className=\{`/g,
    allowed: new Set(["src/lib/utils.ts"]),
  },
];

const violations = [];
for (const file of files) {
  const name = relative(file);
  const text = fs.readFileSync(file, "utf8");
  for (const rule of rules) {
    if (rule.allowed.has(name)) continue;
    const matches = [...text.matchAll(rule.pattern)];
    for (const match of matches) {
      const line = text.slice(0, match.index).split("\n").length;
      violations.push(`${name}:${line} ${rule.name}`);
    }
  }
}

if (violations.length > 0) {
  console.error("boundaries: policy violations (see AGENTS.md):");
  for (const violation of violations) console.error(`  ${violation}`);
  process.exit(1);
}

console.log(`boundaries: ${rules.length} rules passed`);
