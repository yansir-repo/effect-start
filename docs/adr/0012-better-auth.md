# ADR 0012 — Sign-in is Better Auth with Google and an allowlist

Status: accepted · supersedes Cloudflare Access (the edge gate, the Worker's JWT check, the E2E service token, `DEV_AUTH`)
Trigger: the template should serve a product as well as an internal tool. Access needs every user in a Zero Trust policy and the Cloudflare account; it has no sign-up, no social login, and it gated the static assets too.
Rule: [AGENTS.md › Boundaries](../../AGENTS.md) · code: `src/core/server/auth.ts`, `src/core/server/auth-routes.ts`, `src/start.ts`, `migrations/0005_auth.sql`, `scripts/session.mjs` · enforced: `scripts/worker-smoke.mjs` (sign-in on the built Worker), `scripts/e2e/auth.spec.ts`

## Decision

**Better Auth, Google only, sessions in D1, one allowlist.** `auth()` (`src/core/server/auth.ts`) is a Better Auth instance per request (its D1 binding and every promise it keeps belong to that request; better-auth issue 11651 is a request hanging on another's pending check). Its tables are `0005_auth.sql`, compiled by Better Auth's own `getMigrations` for D1, so its runtime schema check is off.

- **Who may sign in** is `ALLOWED_EMAILS` (comma-separated), a Worker secret: the repository is public. It is checked at every sign-in (`user.validateUserInfo`: create, link and every OAuth sign-in), so no one else gets a user row, and on every request (`requireUser`), so removing an address takes effect at once. The provider must have verified the email. Production allows the owner's address only.
- **A request is a `User`** when its session cookie names a live session of an admitted user; `User.id` is the email, lowercased, and `tasks.owner` keeps holding it, so the rows Access users owned stay theirs. `requireUser` fails with `AccessDenied` (`signed-out` | `not-allowed`).
- **The sign-in paths are answered by the request middleware**, before any route (`authRoute`, `src/core/server/auth-routes.ts`): `GET /login` (plain HTML, no script), `POST /login/google` (Better Auth's `signInSocial`, turned into a redirect carrying its state cookie), `POST /logout`, and `/api/auth/*` (Better Auth's handler: the OAuth callback). Every route below reads a verified `context.user`; no route handles "no user". A refused page navigation is redirected to `/login` (or told it is not allowed); anything else gets 401/403, and the browser's RPC client reloads the document on 401.
- **CSRF** stays provenance (ADR 0003): the sign-in and sign-out forms are same-origin POSTs; the session cookie is `SameSite=Lax`; Better Auth checks the origin of its own POSTs.
- **CSP `form-action` names the provider** (`SIGN_IN_ORIGINS`, `src/core/shared/sign-in.ts`): the sign-in form posts to `/login/google`, which redirects to Google, and browsers check a form's redirect against `form-action` too. With `'self'` alone Chrome and WebKit both blocked sign-in; `scripts/e2e/auth.spec.ts` asserts the browser reaches Google.
- **Machines sign in by session, not by a bypass.** `DEV_AUTH` is gone. The smoke, the local E2E and the staging E2E write a session the way Google sign-in writes it and sign its cookie with the target's secret (`scripts/session.mjs`), as the E2E identity `e2e@effect-start.test`: a `.test` address (RFC 6761) no provider can verify, allowed on staging and locally, never on production. The smoke proves the built Worker accepts that cookie, so a Better Auth change to its format fails there.
- **Deploy verification needs no credentials**: every Worker response names its build (`x-build`, the commit), and `verify-deployed.mjs` requires every one of 20 requests to the public `/login` to name the commit being deployed, and the build's first-load files to answer, in 3 consecutive rounds. The first staging run without the header settled on static files alone while the previous version still answered some Worker requests.

Secrets per target: `BETTER_AUTH_SECRET` (distinct per target), `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `ALLOWED_EMAILS`, set with `cf workers secrets bulk-edit` and declared in `cloudflare.config.ts` (`bindings.secret()`); `vp dev` reads them from `.dev.vars`. The GitHub `deploy` job holds only `STAGING_BETTER_AUTH_SECRET`, to sign the staging E2E session. Google's OAuth client lists the callback of each origin: `http://localhost:5173` (so `vp dev` is pinned to 5173), staging and production.

## Removed

The Zero Trust Access applications `effect-start` and `effect-start-staging`, their AUDs in `TARGETS`, the Worker's JWT verification (`jose`), the E2E service token secrets (`CF_ACCESS_CLIENT_ID`/`SECRET`) and the `DEV_AUTH` binding. To restore Access in front, recreate an application per hostname; the app's own check would then need a JWT path beside the session.

## Alternatives rejected

- **Keep Access and add Better Auth behind it.** Two sign-ins for one user, and Access still decides who can reach the page.
- **Access or Better Auth, switched per target.** One more axis to test for a template with one owner; the user asked for a hard cut.
- **Auth.js / Lucia.** Auth.js is maintained by the Better Auth team since 2025; Lucia is a learning resource now. Clerk/WorkOS move the user table out of D1.
- **A test-only sign-in route for the E2E.** A route that signs anyone in is a back door whatever guards it; a session written to the target's database needs that database and that target's secret.
- **The `better-auth/client` in the browser.** Sign-in and sign-out are forms; the browser runs no auth code (ADR 0011).

## Removal condition

The app needs a second provider, email sign-in or organizations: extend `auth()` (still one instance per request) and say how the allowlist applies. Better Auth stops supporting D1 natively, or its cookie format changes: the smoke fails first.
