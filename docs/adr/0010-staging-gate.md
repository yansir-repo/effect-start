# ADR 0010 — Production deploys only the build staging passed

Status: accepted · replaces the Workers Builds deploy (see "Removed") · its Access parts (staging's Access application, the E2E service token) are superseded by [0012](0012-better-auth.md)
Trigger: a push to `main` went straight to production; the browser E2E ran against a local dev server, and the deployed E2E wrote its test rows into the production D1.
Rule: [AGENTS.md › Style](../../AGENTS.md) · code: `cloudflare.config.ts` (`TARGETS`, `workerEnv`), `scripts/deploy.mjs`, `scripts/seed-remote.mjs`, `scripts/verify-deployed.mjs`, `.github/workflows/verify.yml` (`deploy` job) · enforced: `src/gate.test.ts` ("production deploys only after staging passed")

## Context

Before this, Cloudflare Workers Builds built and deployed every push to `main`. Its build image has no browser, so nothing exercised the deployed Worker with Access, a remote D1 and real edges before users did; and the only deployed E2E target was production itself.

## Decision

A second deploy target, **staging**, mirrors production: Worker `effect-start-staging` at `effect-start-staging.yansir.workers.dev`, D1 `effect-start-staging-db`, and an Access application with the same policies as production's (members by email; the E2E service token as `non_identity`). `TARGETS` in `cloudflare.config.ts` is the one place each target's Worker name, D1 and Access AUD live.

**One build, every target.** `vp build` writes one output; `scripts/deploy.mjs <target>` deploys a temporary copy with only the target's `name` and `env` swapped in (`workerEnv`). For production the swap must be a no-op, or the deploy is refused, so the code staging tested is the code production runs.

The GitHub Actions `deploy` job (push to `main`; the `static` and `e2e` jobs are for branches and pull requests) builds once and snapshots the output (`EFFECT_START_OUTPUT`); every deploy reads the snapshot, so the checks may load `vite.config.ts` (which clears `.cloudflare/output`) while it ships. Then, side by side: the checks (`check:skew`, ADR 0009; `vp run ci`, whose rebuild must equal the snapshot byte for byte, `diff -rq`) and the staging proof (deploy and seed it, `verify-deployed.mjs staging`, the Playwright E2E in Chrome and WebKit). Only if both passed: deploy production, `verify-deployed.mjs production` (read-only: in 3 consecutive rounds, 5 documents each answer 200 and reference only files of the snapshot being deployed, and every such file answers 200 5 times; polled every 2 s within a bounded window. A document of the previous build is not settled even when its own files answer: during propagation both builds answer at one edge, and a check that accepted either let the E2E start while the new files still 404ed). About two minutes from push to production. `concurrency: deploy-production` serializes deploys.

Credentials are repository secrets: `CLOUDFLARE_API_TOKEN` (account token "effect-start GitHub deploy": Workers Scripts Write, D1 Write, Account Settings Read, this account only), `CLOUDFLARE_ACCOUNT_ID`, and the E2E service token (`CF_ACCESS_CLIENT_ID`/`SECRET`; `scripts/access-env.mjs` reads them from the environment, else `.dev.vars`).

## Removed

The Workers Builds trigger "Deploy production" on Worker `effect-start` (tag `748526313e5342019721c1c6161d77a5`): branch `main`, root `/`, build `pnpm exec vp run ci`, deploy `node scripts/deploy-prod.mjs`. Two deployers would race, and that one could not run the E2E. To restore it, recreate the trigger with those settings (`cf builds triggers create`) and deploy `node scripts/deploy.mjs production`.

## Alternatives rejected

- **Keep Workers Builds, add a staging step there.** No browser in its image: staging would only get the smoke.
- **Preview versions of the production Worker** (`versions upload` + preview URL). A version carries its bindings, so a preview that uses a staging D1 is a version that must not be promoted, and preview hostnames are outside the production Access application.
- **Build per target (`--mode staging`).** Two builds: staging would test a different artifact.

## Removal condition

Workers Builds (or the platform) can run a browser against a deployed version and gate promotion on it; then the deploy can move back and this job goes. Staging stays as long as E2E needs a deployed target that is not production.
