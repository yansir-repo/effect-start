import { bindings, defineConfig } from "cf/config";

/**
 * The Worker is TanStack Start's server entry; the RPC route inside it is the
 * Effect contract (`src/routes/api/rpc.ts`).
 *
 * Every deploy target, the one place its Worker name, URL, D1 database and
 * Access application live. A build is made once; `scripts/deploy.mjs` deploys that
 * same output to staging and then to production by swapping in the target's
 * `name` and `env` (`workerEnv`), so what staging tested is what ships.
 */
export const TARGETS = {
  production: {
    worker: "effect-start",
    url: "https://effect-start.yansir.workers.dev",
    d1: { name: "effect-start-db", id: "8b8dca0b-4c6d-4b47-b4b7-be41ff5da3bb" },
    // Cloudflare Access (Zero Trust) app "effect-start".
    accessAud: "b2cdc81ee3dcbf7abd783b19b4c2f4e91d7b8072976898c06e9ecb210ccaa47d",
  },
  staging: {
    worker: "effect-start-staging",
    url: "https://effect-start-staging.yansir.workers.dev",
    d1: { name: "effect-start-staging-db", id: "52bbbdf3-98c7-4864-b2b9-290fe5e416b1" },
    // Cloudflare Access app "effect-start-staging": the same policies as production.
    accessAud: "247ccd886ce5b7042acc726734bffca6a1a870e99fffb60c0da553d5177a1296",
  },
} as const;

export type Target = keyof typeof TARGETS;

/** The production D1 id: local dev persists its simulated D1 under it (`scripts/db-local.mjs`). */
export const D1_DATABASE_ID = TARGETS.production.d1.id;

/**
 * A target's bindings. `deployed` is false only for `cf dev`, where the Worker
 * runs on localhost and `DEV_AUTH` is the explicit local bypass.
 */
export const workerEnv = (target: Target, deployed: boolean) => ({
  DB: bindings.d1(TARGETS[target].d1),
  // The Worker verifies the forwarded Access JWT against the team's JWKS and this AUD.
  ACCESS_TEAM_DOMAIN: bindings.text("nosunthx.cloudflareaccess.com"),
  ACCESS_AUD: bindings.text(TARGETS[target].accessAud),
  // Explicit local-only bypass. Deployed targets are "0"; `cf dev` is "1".
  // Never turn this into a deploy-time secret or a deployed default.
  DEV_AUTH: bindings.text(deployed ? "0" : "1"),
});

export default defineConfig(({ mode }) => {
  const deployed = mode !== "development";
  return {
    worker: {
      name: TARGETS.production.worker,
      compatibilityDate: "2026-10-01",
      compatibilityFlags: ["nodejs_compat"],
      entrypoint: "@tanstack/react-start/server-entry",
      // Traces are head-sampled (deployed 10%, development every request);
      // logs, where the Effect span lines and beacons are, are kept at 1.
      // Sampling decides what is observed, never what happened: an absent
      // span or line is not evidence that nothing failed (docs/observability.md).
      observability: {
        enabled: true,
        traces: { enabled: true, headSamplingRate: deployed ? 0.1 : 1 },
        logs: { enabled: true, headSamplingRate: 1 },
        redactQueryString: true,
      },
      env: workerEnv("production", deployed),
    },
  };
});
