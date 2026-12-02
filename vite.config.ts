import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { cloudflare } from "@cloudflare/vite-plugin";
import pandacss from "@pandacss/dev/postcss";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite-plus";

/**
 * Server-only code must never be in the browser bundle. This is checked on the
 * client environment's actual module graph after bundling, so it holds no
 * matter how the module got there (static, dynamic or re-exported import).
 * `src/app/server/preload.ts` is the one server module the client may contain:
 * Start's compiler removes its server branch (`createIsomorphicFn`).
 *
 * Effect is server-only too (docs/adr/0011-effect-stays-on-the-server.md): the
 * browser imports a schema or the RPC group as a type, never as a value.
 */
const SERVER_ONLY: ReadonlyArray<RegExp> = [
  /^cloudflare:/,
  /\/src\/(?:core|tasks)\/server\//,
  /\/src\/app\/server\/(?!preload\.ts$)/,
  /\/node_modules\/(?:.*\/)?(?:effect|@effect\/[^/]+|jose)\//,
  /@tanstack\/react-start\/server/,
];

const clientBoundary = (): Plugin => ({
  name: "effect-start:client-boundary",
  applyToEnvironment: (environment) => environment.name === "client",
  generateBundle(_options, bundle) {
    const leaks = Object.values(bundle).flatMap((output) =>
      output.type === "chunk"
        ? output.moduleIds
            .filter((id) => SERVER_ONLY.some((pattern) => pattern.test(id)))
            .map((id) => `${output.fileName} ← ${id}`)
        : [],
    );
    if (leaks.length > 0) {
      this.error(`server-only modules in the client bundle:\n  ${leaks.join("\n  ")}`);
    }
  },
});

/**
 * The RPC wire contract's identity: a hash of the committed snapshot, which
 * `check:contract` keeps equal to the schemas. Client and Worker of one build
 * carry the same value, so a request from another build's client is
 * recognized by the RPC route (`src/core/shared/contract-version.ts`).
 */
const rpcContract = createHash("sha256")
  .update(readFileSync(new URL("./docs/rpc-contract.json", import.meta.url)))
  .digest("hex")
  .slice(0, 16);

/**
 * The build's identity: the commit it was built from. Every Worker response
 * names it (`x-build`, `src/start.ts`), so a deploy is settled when every
 * response names the commit being deployed (`scripts/verify-deployed.mjs`).
 * Deterministic: two builds of one commit are byte-identical.
 */
const build = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();

/**
 * The judgments of the code CI can make, in one list. `ci` (and so the Workers
 * Builds build step and `verify`) runs exactly these. `build` is not a judgment:
 * it is the artifact the judgments allow.
 */
export const JUDGMENTS = [
  "check:types",
  "check:lint",
  "check:fmt",
  "test",
  "check:contract",
  "check:boundaries",
] as const;

/**
 * Judgments `verify` (and so `pre-push`) makes beyond `ci`.
 * `check:effect` is the native, pinned `effect-scan` binary (strict: errors and
 * warnings fail), which a CI runner does not install; `git push --no-verify`
 * bypasses it, and nothing remote catches that. It moves into `JUDGMENTS` when
 * CI can install the scanner.
 * `check:skew` boots the previous release on this commit's schema
 * (scripts/check-skew.mjs): it needs full history and builds a second tree, so
 * it is not in `ci`; the deploy workflow runs it before anything is deployed.
 */
export const LOCAL_ONLY_JUDGMENTS = ["check:effect", "check:skew"] as const;

const run = (tasks: ReadonlyArray<string>) => tasks.map((task) => `vp run ${task}`);

/**
 * The Worker build is the Start SSR environment: the Cloudflare plugin turns
 * `@tanstack/react-start/server-entry` into the deployable Worker. Tests run
 * the same resolver (the `@/` alias) without the framework plugins.
 */
export default defineConfig({
  resolve: {
    tsconfigPaths: true,
    // An optional peer Think's import graph names but never runs:
    // `src/app/server/no-just-bash.ts` (failure model, removal condition).
    alias: {
      "just-bash": fileURLToPath(new URL("./src/app/server/no-just-bash.ts", import.meta.url)),
    },
  },
  // The OAuth callback and the E2E's base URL name this port: when it is
  // taken, `vp dev` fails instead of moving to another one.
  server: { port: 5173, strictPort: true },
  define: { __RPC_CONTRACT__: JSON.stringify(rpcContract), __BUILD__: JSON.stringify(build) },
  plugins: process.env.VITEST
    ? []
    : [
        tanstackStart(),
        viteReact(),
        cloudflare({ viteEnvironment: { name: "ssr" } }),
        clientBoundary(),
      ],
  // Panda fills the cascade layers declared in `src/app.css` from
  // panda.config.ts and the styles extracted from `src/`.
  css: { postcss: { plugins: [pandacss()] } },
  // Every request environment logs its spans (`src/core/server/telemetry.ts`);
  // a passing test's console is noise, a failing one's is evidence.
  test: { include: ["src/**/*.test.ts"], environment: "node", silent: "passed-only" },
  fmt: {
    ignorePatterns: [
      "docs/**",
      "migrations/**",
      "pnpm-lock.yaml",
      "src/routeTree.gen.ts",
      ".cloudflare/**",
      "data/**",
      "styled-system/**",
      "test-results/**",
      "playwright-report/**",
    ],
  },
  lint: {
    // `styled-system` is generated by `panda codegen`; scripts are host tooling.
    ignorePatterns: ["scripts/**", "src/routeTree.gen.ts", "styled-system/**"],
    options: { typeAware: true, typeCheck: true },
    rules: { "no-var": "error", "typescript/no-explicit-any": "error" },
  },
  staged: { "*": "vp check --fix --no-error-on-unmatched-pattern" },
  run: {
    cache: { scripts: false },
    tasks: {
      dev: { command: "vp dev", cache: false },
      build: { command: "vp build", cache: false },
      // Both generated type sources are rebuilt first: `cf workers types`
      // (Cloudflare.Env from cloudflare.config.ts) and `panda codegen`
      // (`styled-system/`: the token, recipe and condition types that make
      // strictTokens a type error). Neither is committed, so neither can drift.
      "check:types": {
        command: ["cf workers types", "node scripts/panda-codegen.mjs", "tsc --noEmit"],
        cache: false,
      },
      "check:lint": { command: "vp lint --deny-warnings", cache: false },
      "check:fmt": { command: "vp fmt --check", cache: false },
      test: { command: "vp test", cache: false },
      "check:contract": { command: "node scripts/check-contract.mjs", cache: false },
      "contract:update": {
        command: "UPDATE_CONTRACT=1 node scripts/check-contract.mjs",
        cache: false,
      },
      "check:boundaries": { command: "node scripts/check-boundaries.mjs", cache: false },
      "check:effect": { command: "node scripts/effect/strict.mjs", cache: false },
      "check:skew": { command: "node scripts/check-skew.mjs", cache: false },
      "db:migrate": { command: "node scripts/db-local.mjs migrate", cache: false },
      "db:seed": { command: "node scripts/db-local.mjs seed", cache: false },
      // Playwright Test against a running `vp run dev` (or BASE_URL); not part of the gate.
      e2e: { command: "playwright test --config scripts/e2e/playwright.config.ts", cache: false },
      // Read-only Workers Observability query (docs/observability.md); not part of the gate.
      observe: { command: "node scripts/observe.mjs", cache: false },
      "pre-commit": { command: "vp staged", cache: false },
      // A push is gated by exactly what `verify` checks: every judgment, the
      // build (and its client-bundle boundary check), the local-only scanner,
      // and the deploy dry-run.
      "pre-push": { command: "vp run verify", cache: false },
      // The artifact: build it, judge its per-route first-load JS against the
      // budget (scripts/bundle-budget.mjs), then boot exactly that output in a
      // local workerd and drive it (scripts/worker-smoke.mjs). Nothing between
      // the build and the smoke loads this config, which would clear the output.
      ci: {
        dependsOn: [...JUDGMENTS],
        command: ["vp build", "node scripts/bundle-budget.mjs", "node scripts/worker-smoke.mjs"],
        cache: false,
      },
      "smoke:worker": { command: "node scripts/worker-smoke.mjs", cache: false },
      // The scanner runs first: the build must be the last thing before the
      // dry-run, because loading this config (any `vp run`) clears
      // `.cloudflare/output` (see scripts/deploy.mjs).
      verify: {
        command: [
          ...run([...LOCAL_ONLY_JUDGMENTS, "ci"]),
          "node scripts/deploy.mjs production --dry-run",
        ],
        cache: false,
      },
    },
  },
});
