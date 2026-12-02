import { betterAuth } from "better-auth";
import { Effect, Schema } from "effect";
import { env } from "cloudflare:workers";
import type { User } from "./user.ts";

/**
 * Sign-in is Better Auth with Google, sessions in D1, and an allowlist
 * (docs/adr/0012-better-auth.md). A request is a `User` when its session
 * cookie names a live session whose user's email the provider verified and
 * `ALLOWED_EMAILS` lists. The allowlist is checked at every sign-in
 * (`validateUserInfo`, so no one else gets a user row) and on every request
 * (`requireUser`, so removing an address takes effect at once).
 *
 * `ALLOWED_EMAILS` is a secret, not a text binding: the repository is public.
 */
export class AccessDenied extends Schema.TaggedError<AccessDenied>()("AccessDenied", {
  /** `signed-out`: no live session. `not-allowed`: a session whose user is not on the allowlist. */
  reason: Schema.Literals(["signed-out", "not-allowed"]),
  message: Schema.String,
}) {}

/** Comma-separated, case-insensitive. */
const isAllowed = (email: string): boolean =>
  env.ALLOWED_EMAILS.split(",")
    .map((entry) => entry.trim().toLowerCase())
    .includes(email.trim().toLowerCase());

const admits = (user: { readonly email?: unknown; readonly emailVerified?: unknown }): boolean =>
  typeof user.email === "string" && user.emailVerified === true && isAllowed(user.email);

/**
 * One Better Auth instance per request: its D1 binding and every promise it
 * keeps belong to that request, so nothing pends across requests in an
 * isolate (better-auth issue 11651; ADR 0001 is the same rule for the RPC runtime).
 * The schema is the migration (`0005_auth.sql`), so the runtime check is off.
 */
export const auth = () =>
  betterAuth({
    database: env.DB,
    secret: env.BETTER_AUTH_SECRET,
    baseURL: env.BETTER_AUTH_URL,
    basePath: "/api/auth",
    socialProviders: {
      google: {
        clientId: env.GOOGLE_CLIENT_ID,
        clientSecret: env.GOOGLE_CLIENT_SECRET,
        prompt: "select_account",
      },
    },
    user: {
      validateUserInfo: ({ user }) =>
        admits(user)
          ? undefined
          : { error: "not_allowed", errorDescription: "This account is not allowed here." },
    },
    advanced: {
      database: { validateSchema: false },
      // The browser credential is this cookie: a cross-site POST never carries
      // it, which closes CSRF's residual gap (docs/adr/0003-provenance-csrf.md).
      defaultCookieAttributes: { sameSite: "lax" },
    },
    telemetry: { enabled: false },
  });

/** The request's user, from its session cookie, or why not. */
export const requireUser = (request: Request): Effect.Effect<User, AccessDenied> =>
  Effect.tryPromise({
    try: () => auth().api.getSession({ headers: request.headers }),
    catch: () => new AccessDenied({ reason: "signed-out", message: "No session" }),
  }).pipe(
    Effect.flatMap((session) =>
      session === null
        ? Effect.fail(new AccessDenied({ reason: "signed-out", message: "No session" }))
        : admits(session.user)
          ? Effect.succeed<User>({ id: session.user.email.trim().toLowerCase() })
          : Effect.fail(new AccessDenied({ reason: "not-allowed", message: "Not allowed" })),
    ),
  );
