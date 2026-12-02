import { auth, type AccessDenied } from "./auth.ts";

/**
 * The HTTP side of sign-in, answered by the request middleware before any
 * route (`src/start.ts`), so every route still reads a verified
 * `context.user`. The sign-in page is plain HTML with no script: signing in
 * costs the browser no JavaScript, and nothing here is hydrated.
 *
 *   GET  /login         the sign-in page (Better Auth's `?error=` shown)
 *   POST /login/google  start Google sign-in: a redirect with the state cookie
 *   POST /logout        end the session, back to /login
 *   *    /api/auth/*    Better Auth itself (the OAuth callback)
 *
 * The POSTs are forms: same-origin by the CSRF middleware (provenance) and
 * Better Auth's own origin check.
 */

const LOGIN = "/login";

const escapeHtml = (text: string): string =>
  text.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);

const page = (status: number, body: string): Response =>
  new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Sign in · effect-start</title><style>:root{color-scheme:light dark;font-family:system-ui,sans-serif}body{margin:0;min-height:100vh;display:grid;place-items:center;background:Canvas;color:CanvasText}main{display:grid;gap:1rem;width:min(22rem,90vw);padding:2rem;border:1px solid GrayText;border-radius:.75rem}h1{margin:0;font-size:1.5rem}p{margin:0;color:GrayText}button{width:100%;padding:.7rem 1rem;border-radius:.5rem;border:1px solid GrayText;background:ButtonFace;color:ButtonText;font:inherit;cursor:pointer}[role=alert]{color:CanvasText;font-weight:600}</style></head><body><main>${body}</main></body></html>`,
    { status, headers: { "content-type": "text/html; charset=utf-8" } },
  );

const signInPage = (error: string | null): Response =>
  page(
    200,
    `<h1>effect-start</h1><p>Sign in to see your tasks.</p>${
      error === null
        ? ""
        : `<p role="alert" data-testid="login-error">${
            error === "not_allowed"
              ? "This Google account is not allowed here."
              : `Sign-in failed (${escapeHtml(error)}). Try again.`
          }</p>`
    }<form method="post" action="/login/google"><button type="submit" data-testid="sign-in-google">Continue with Google</button></form>`,
  );

const notAllowedPage = (): Response =>
  page(
    403,
    `<h1>Not allowed</h1><p>This account is signed in but not allowed here.</p><form method="post" action="/logout"><button type="submit">Sign out</button></form>`,
  );

/** A redirect that keeps the cookies a Better Auth call set. */
const redirect = (location: string, from: Response): Response => {
  const headers = new Headers({ location });
  for (const cookie of from.headers.getSetCookie()) headers.append("set-cookie", cookie);
  return new Response(null, { status: 302, headers });
};

const startGoogle = (request: Request): Promise<Response> =>
  auth()
    .api.signInSocial({
      body: { provider: "google", callbackURL: "/", errorCallbackURL: LOGIN },
      headers: request.headers,
      asResponse: true,
    })
    .then((response) =>
      response
        .clone()
        .json()
        .then((body: unknown) => {
          const url =
            typeof body === "object" && body !== null && "url" in body ? body.url : undefined;
          return typeof url === "string" ? redirect(url, response) : signInPage("no_provider_url");
        }),
    );

const signOut = (request: Request): Promise<Response> =>
  auth()
    .api.signOut({ headers: request.headers, asResponse: true })
    .then((response) => redirect(LOGIN, response));

/** The response for a sign-in path, or `undefined` for every other request. */
export const authRoute = (request: Request): Promise<Response> | undefined => {
  const url = new URL(request.url);
  if (url.pathname === LOGIN && request.method === "GET") {
    return Promise.resolve(signInPage(url.searchParams.get("error")));
  }
  if (url.pathname === `${LOGIN}/google` && request.method === "POST") return startGoogle(request);
  if (url.pathname === "/logout" && request.method === "POST") return signOut(request);
  if (url.pathname.startsWith("/api/auth/")) return auth().handler(request);
  return undefined;
};

const wantsDocument = (request: Request): boolean =>
  request.method === "GET" &&
  (request.headers.get("sec-fetch-dest") === "document" ||
    (request.headers.get("accept") ?? "").includes("text/html"));

/**
 * A refused request. A page navigation goes to sign-in (or is told it is not
 * allowed); anything else gets the status, and the browser's RPC client
 * reloads the document on 401 so the navigation takes it there.
 */
export const refusal = (request: Request, denied: AccessDenied): Response =>
  denied.reason === "signed-out"
    ? wantsDocument(request)
      ? new Response(null, { status: 302, headers: { location: LOGIN } })
      : new Response("Unauthorized", { status: 401 })
    : wantsDocument(request)
      ? notAllowedPage()
      : new Response("Forbidden", { status: 403 });
