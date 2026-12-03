import { bindings, defineConfig, exports } from "cf/config";

/**
 * The Worker is `src/server.ts`: TanStack Start, plus the chat agent's Durable
 * Object (docs/adr/0013-think-chat-agent.md). The RPC route inside Start is the
 * Effect contract (`src/routes/api/rpc.ts`).
 *
 * Every deploy target, the one place its Worker name, URL and D1 database
 * live. A build is made once; `scripts/deploy.mjs` deploys that
 * same output to staging and then to production by swapping in the target's
 * `name` and `env` (`workerEnv`), so what staging tested is what ships.
 */
export const TARGETS = {
  production: {
    worker: "effect-start",
    url: "https://effect-start.yansir.workers.dev",
    d1: { name: "effect-start-db", id: "8b8dca0b-4c6d-4b47-b4b7-be41ff5da3bb" },
    chatModel: "@cf/deepseek-ai/deepseek-v4.1-flash-1017",
  },
  staging: {
    worker: "effect-start-staging",
    url: "https://effect-start-staging.yansir.workers.dev",
    d1: { name: "effect-start-staging-db", id: "52bbbdf3-98c7-4864-b2b9-290fe5e416b1" },
    chatModel: "@cf/deepseek-ai/deepseek-v4.1-flash-1017",
  },
} as const;

export type Target = keyof typeof TARGETS;

/** The production D1 id: local dev persists its simulated D1 under it (`scripts/db-local.mjs`). */
export const D1_DATABASE_ID = TARGETS.production.d1.id;

/** `vp dev`'s origin: Google's OAuth client lists its callback, so the port is fixed. */
export const DEV_URL = "http://localhost:5173";

/**
 * A target's bindings. `deployed` is false only for `vp dev` (localhost).
 *
 * Sign-in (docs/adr/0012-better-auth.md): Better Auth at the target's own URL;
 * the secrets are set on each Worker (`cf workers secrets`) and in `.dev.vars`
 * for `vp dev`, never in this public repository. `ALLOWED_EMAILS` is the
 * allowlist (comma-separated).
 *
 * The chat agent (docs/adr/0013-think-chat-agent.md): one Durable Object per
 * user (`ChatAgent`), and the target's model. `vp dev` runs the scripted model
 * and has no `AI` binding, so it needs no Cloudflare credentials; `CHAT_LIVE=1 vp dev`
 * runs the target's model through a remote `AI` binding instead (the account
 * `cf login` holds; Workers AI has no local simulator).
 */
export const workerEnv = (target: Target, deployed: boolean, live = deployed) => ({
  DB: bindings.d1(TARGETS[target].d1),
  BETTER_AUTH_URL: bindings.text(deployed ? TARGETS[target].url : DEV_URL),
  BETTER_AUTH_SECRET: bindings.secret(),
  GOOGLE_CLIENT_ID: bindings.secret(),
  GOOGLE_CLIENT_SECRET: bindings.secret(),
  ALLOWED_EMAILS: bindings.secret(),
  ChatAgent: bindings.durableObject({ worker: TARGETS[target].worker, exportName: "ChatAgent" }),
  CHAT_MODEL: bindings.text(live ? TARGETS[target].chatModel : "scripted"),
  ...(live ? { AI: bindings.ai({ dev: { remote: true } }) } : {}),
});

export default defineConfig(({ mode }) => {
  const deployed = mode !== "development";
  return {
    worker: {
      name: TARGETS.production.worker,
      compatibilityDate: "2026-11-29",
      compatibilityFlags: ["nodejs_compat"],
      entrypoint: "./src/server.ts",
      exports: { ChatAgent: exports.durableObject({ storage: "sqlite" }) },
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
      env: workerEnv("production", deployed, deployed || process.env.CHAT_LIVE === "1"),
    },
  };
});
