import { bindings, defineConfig } from "cf/config";

/**
 * The Worker is TanStack Start's server entry; the RPC route inside it is the
 * Effect contract (`src/routes/api/rpc.ts`).
 *
 * `DB.id` is a placeholder so the repository builds without an account. Create
 * the database once (`cf d1 create effect-start-db`) and put its id here (and in
 * `wrangler`-style tooling) before deploying for real.
 */
export default defineConfig(() => ({
  worker: {
    name: "effect-start",
    compatibilityDate: "2026-10-01",
    compatibilityFlags: ["nodejs_compat"],
    entrypoint: "@tanstack/react-start/server-entry",
    observability: { enabled: true },
    env: {
      DB: bindings.d1({
        name: "effect-start-db",
        id: "7c9e6679-7425-40de-944b-e07fc1f90ae7",
      }),
    },
  },
}));
