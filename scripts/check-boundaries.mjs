/**
 * Source-level policy gate: where Effect programs are run, where server
 * functions are declared, and the UI rules from AGENTS.md that would otherwise
 * be prose (one validator, one token set, one class merger, one styling system).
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
    // Data is read and written through the RPC contract only; the SSR preload
    // calls it in-process (`src/app/server/preload.ts`). A server function is
    // a second HTTP endpoint with its own validation and serialization.
    name: "no createServerFn: the RPC is the only data endpoint",
    pattern: /\bcreateServerFn\s*\(/g,
    allowed: new Set([]),
  },
  {
    // Every runner: runPromise, runPromiseExit, runSync, runSyncExit, runFork, …
    name: "Effect.run* only in declared executable edges",
    pattern: /\bEffect\.run\w*|\bimport\s*\{[^}]*\brun\w*[^}]*\}\s*from\s*["']effect\/Effect["']/g,
    allowed: new Set(["src/app/server/runtime.ts"]),
  },
  {
    name: "no zod: Effect Schema (src/tasks/shared/tasks.ts) is the only validator",
    pattern: /from\s+["']zod(?:\/[^"']*)?["']/g,
    allowed: new Set(),
  },
  {
    name: "no literal colors in components: use the tokens in panda.config.ts",
    pattern: /#[0-9a-fA-F]{3,8}\b|\b(?:rgb|hsl|oklch)a?\(/g,
    allowed: new Set(),
  },
  {
    // strictTokens admits `"[raw]"` as an escape hatch; here it is closed, so
    // every token-mapped value is a token from panda.config.ts.
    name: "no arbitrary `[value]` styles: add a token to panda.config.ts",
    pattern: /:\s*["'`]\[[^"'`]*\]["'`]/g,
    allowed: new Set(),
  },
  {
    name: "classes come from css()/recipes and merge only through cx() (styled-system/css)",
    pattern: /\b(?:twMerge|clsx|cn)\s*\(|className=["'`]|className=\{\s*["'`]/g,
    allowed: new Set(),
  },
  {
    name: "one styling system: Panda + Ark (no Tailwind, Radix, cva/clsx)",
    pattern:
      /from\s+["'](?:radix-ui|@radix-ui\/[^"']*|tailwindcss|tailwind-merge|clsx|class-variance-authority)["']/g,
    allowed: new Set(),
  },
];

/**
 * The layers (AGENTS.md › Layers): `core` is generic machinery (and the UI kit
 * in `src/components/`), `tasks` the example domain, `app` the composition
 * (the executable edge, the RPC server, the SSR preload, the routes and the
 * Start entry). An import may only point down: app → tasks → core.
 */
const LAYERS = [
  { layer: "core", owns: /^src\/(?:core|components)\// },
  { layer: "tasks", owns: /^src\/tasks\// },
  { layer: "app", owns: /^src\/(?:app\/|routes\/|start\.ts$|router\.tsx$|routeTree\.gen\.ts$)/ },
];
const MAY_IMPORT = { core: ["core"], tasks: ["tasks", "core"], app: ["app", "tasks", "core"] };
const layerOf = (name) => LAYERS.find((entry) => entry.owns.test(name))?.layer;
const SPECIFIER = /(?:from|import)\s*\(?\s*["']((?:\.{1,2}|@)\/[^"'?]+)/g;
const target = (importer, specifier) =>
  specifier.startsWith("@/")
    ? `src/${specifier.slice(2)}`
    : path.posix.normalize(path.posix.join(path.posix.dirname(importer), specifier));

const violations = [];
for (const file of files) {
  const name = relative(file);
  const from = layerOf(name);
  if (from === undefined) continue;
  const text = fs.readFileSync(file, "utf8");
  for (const match of text.matchAll(SPECIFIER)) {
    const to = layerOf(target(name, match[1]));
    if (to !== undefined && !MAY_IMPORT[from].includes(to)) {
      const line = text.slice(0, match.index).split("\n").length;
      violations.push(
        `${name}:${line} layer ${from} imports ${to} (${match[1]}): imports point down, app → tasks → core`,
      );
    }
  }
}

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

console.log(`boundaries: ${rules.length + 1} rules passed`);
