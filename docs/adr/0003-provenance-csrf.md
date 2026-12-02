# ADR 0003 — CSRF is request provenance, not a token

Status: accepted (since `566d6da`; replaced the `pk_csrf` double-submit cookie) · revisited by [0012](0012-better-auth.md): see "Since 0012"
Trigger: the double-submit cookie was skipped in exactly the cross-site case.
Rule: [AGENTS.md › Boundaries › CSRF](../../AGENTS.md) · code: `csrf` in `src/start.ts`; the `csrf` check in `scripts/e2e.mjs`

## Failure model

A page on another origin makes the victim's browser send a state-changing request that carries the Access cookie (`CF_Authorization`). Access authenticates it; nothing about the credential distinguishes it from a real one.

The previous defence was a double-submit cookie `pk_csrf` (`SameSite=Strict`) checked only when present. A cross-site request never carries a `Strict` cookie, so the check was skipped for precisely the requests it existed to refuse.

## Decision

`createCsrfMiddleware` runs before auth on every server-function call (any method) and every unsafe-method request on any route (`/api/rpc`, `/api/telemetry`, …):

- `Sec-Fetch-Site` present → only `same-origin` passes.
- No Fetch Metadata → a present `Origin`, else `Referer`, must be same-origin.
- None of the three → not browser-originated (every browser with Fetch Metadata or Origin-on-POST sends one). The request goes on to the Access check and must hold its own credential (service token, `curl`, the E2E/smoke clients).

The browser stamps these headers; the attacking page can neither remove nor forge them. Safe-method page loads are not checked: they are read-only, and cross-origin reads are already blocked by the absent CORS.

Residual gap: a legacy browser that sends neither Fetch Metadata nor `Origin` on a cross-site POST. There the only defence is the `SameSite` attribute configured on the Access application's cookie.

## Alternatives rejected

- **Fix the double-submit cookie** (always issue it, always require it on browser requests). Needs a cookie issued before the first write, client header plumbing in every transport, and a way to tell browsers from machine clients — which is the provenance check anyway.
- **Synchronizer token in server state.** Adds per-session state to a stateless Worker for a guarantee the browser already provides.
- **`SameSite` on the Access cookie alone.** Configured outside this repository, so not enforceable or testable here.

## Removal condition

Any of: a supported browser that sends neither Fetch Metadata nor `Origin` on cross-site POST; a browser client on another origin that must call `/api/rpc` (needs CORS + an explicit origin allowlist or a token); or Access stops being the only browser credential (a first-party session cookie would need its own `SameSite` review). Then this ADR is revisited, not the middleware's `filter` widened.

## Since 0012

Access is gone; the browser credential is the first-party Better Auth session cookie, set `SameSite=Lax` in this repository (`advanced.defaultCookieAttributes` in `src/core/server/auth.ts`). A cross-site POST does not carry it, so the residual gap above (a legacy browser with neither Fetch Metadata nor `Origin`) is closed by the cookie itself, and that defence is now in the code instead of an Access application's setting. The provenance check stays: it refuses the request before the session is read, and it covers the sign-in and sign-out forms. Machine clients (the E2E setup client) now hold a session cookie instead of a service token.
