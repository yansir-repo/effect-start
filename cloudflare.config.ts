import { bindings, defineConfig } from "cf/config";

/**
 * The Worker is TanStack Start's server entry; the RPC route inside it is the
 * Effect contract (`src/routes/api/rpc.ts`).
 *
 * `DB.id` is a placeholder so the repository builds without an account. Create
 * the database once (`cf d1 create effect-start-db`) and put its id here (and in
 * `wrangler`-style tooling) before deploying for real.
 */
/** The deployed D1 database. The one place its id lives: dev, migrations and deploy import it. */
export const D1_DATABASE_ID = "8b8dca0b-4c6d-4b47-b4b7-be41ff5da3bb";

export default defineConfig(({ mode }) => {
  const production = mode === "production";
  return {
    worker: {
      name: "effect-start",
      compatibilityDate: "2026-10-01",
      compatibilityFlags: ["nodejs_compat"],
      entrypoint: "@tanstack/react-start/server-entry",
      // Traces are head-sampled (production 10%, development every request);
      // logs, where the Effect span lines and beacons are, are kept at 1.
      // Sampling decides what is observed, never what happened: an absent
      // span or line is not evidence that nothing failed (docs/observability.md).
      observability: {
        enabled: true,
        traces: { enabled: true, headSamplingRate: production ? 0.1 : 1 },
        logs: { enabled: true, headSamplingRate: 1 },
        redactQueryString: true,
      },
      env: {
        DB: bindings.d1({
          name: "effect-start-db",
          id: D1_DATABASE_ID,
        }),
        // Cloudflare Access (Zero Trust) app "effect-start"; the Worker verifies the
        // forwarded JWT against the team's JWKS and this app's AUD.
        ACCESS_TEAM_DOMAIN: bindings.text("nosunthx.cloudflareaccess.com"),
        ACCESS_AUD: bindings.text(
          "b2cdc81ee3dcbf7abd783b19b4c2f4e91d7b8072976898c06e9ecb210ccaa47d",
        ),
        // Explicit local-only bypass. Production is "0"; `cf dev` is "1".
        // Never turn this into a deploy-time secret or a production default.
        DEV_AUTH: bindings.text(production ? "0" : "1"),
      },
    },
  };
});
