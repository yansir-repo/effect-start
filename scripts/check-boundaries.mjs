/**
 * Server/client boundary gate.
 *
 * The one Vite failure this repo has hit is a top-level `cloudflare:workers`
 * import reaching the client bundle. Keep the executable edges and the server
 * function stub explicit, so that class of error fails a gate instead of a dev
 * server.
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
    name: "cloudflare:workers only in server-only modules",
    pattern: /from\s+["']cloudflare:workers["']/g,
    allowed: new Set([
      "src/routes/api/rpc.ts",
      "src/server/access.ts",
      "src/server/export-run.ts",
      "src/server/tasks-run.ts",
    ]),
  },
  {
    name: "@tanstack/react-start/server only in the SSR preload edge",
    pattern: /from\s+["']@tanstack\/react-start\/server["']/g,
    allowed: new Set(["src/server/tasks-run.ts"]),
  },
  {
    name: "createServerFn only in the SSR preload stub",
    pattern: /\bcreateServerFn\s*\(/g,
    allowed: new Set(["src/server/tasks-fn.ts"]),
  },
  {
    name: "Effect.run* only in declared executable edges",
    pattern: /\bEffect\.run(?:Promise|Sync|Fork|Callback)\s*\(/g,
    allowed: new Set(["src/server/tasks-run.ts", "src/server/export-run.ts"]),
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
  console.error("boundaries: server-only code escaped its declared edge:");
  for (const violation of violations) console.error(`  ${violation}`);
  process.exit(1);
}

console.log("boundaries: 4 rules passed");
