/**
 * A signed-in session without a browser sign-in, for the machines that test
 * the app: the built-Worker smoke, the local and staging E2E. It is what
 * Better Auth itself writes after a Google sign-in (a `user` and a `session`
 * row, docs/adr/0012-better-auth.md) and the cookie it sets (the session
 * token, HMAC-SHA256-signed with the target's `BETTER_AUTH_SECRET`, as
 * better-call's `signCookieValue`). The smoke proves the built Worker accepts
 * it, so a Better Auth upgrade that changes either fails there.
 *
 * The identity is `E2E_EMAIL`, in the reserved `.test` domain (RFC 6761): no
 * sign-in provider can verify it, so allowing it (staging, local) admits only
 * holders of that target's secret and database. Production never allows it
 * and is never given a session by a script.
 */
import { randomBytes, webcrypto } from "node:crypto";

export const E2E_EMAIL = "e2e@effect-start.test";
const E2E_USER = "e2e-user";
const DAY_MS = 86_400_000;

const sqlString = (value) => `'${String(value).replaceAll("'", "''")}'`;

/** A fresh session token and the SQL that makes it a live session of `email` (the E2E user). */
export const newSession = ({ email = E2E_EMAIL, now = Date.now() } = {}) => {
  const userId = email === E2E_EMAIL ? E2E_USER : `user-${email}`;
  const token = randomBytes(24).toString("base64url");
  const at = new Date(now).toISOString();
  const expires = new Date(now + DAY_MS).toISOString();
  const sql = [
    `INSERT OR IGNORE INTO "user" ("id", "name", "email", "emailVerified", "image", "createdAt", "updatedAt") VALUES (${sqlString(userId)}, 'E2E', ${sqlString(email)}, 1, NULL, ${sqlString(at)}, ${sqlString(at)});`,
    `INSERT INTO "session" ("id", "expiresAt", "token", "createdAt", "updatedAt", "ipAddress", "userAgent", "userId") VALUES (${sqlString(`e2e-${token.slice(0, 12)}`)}, ${sqlString(expires)}, ${sqlString(token)}, ${sqlString(at)}, ${sqlString(at)}, NULL, 'e2e', ${sqlString(userId)});`,
  ].join("\n");
  return { token, sql };
};

/** Better Auth's session cookie for `token` at `baseURL` (`__Secure-` over HTTPS). */
export const sessionCookie = async (token, secret, baseURL) => {
  const key = await webcrypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await webcrypto.subtle.sign("HMAC", key, new TextEncoder().encode(token));
  const signed = `${token}.${Buffer.from(signature).toString("base64")}`;
  const secure = new URL(baseURL).protocol === "https:";
  return {
    name: `${secure ? "__Secure-" : ""}better-auth.session_token`,
    value: encodeURIComponent(signed),
    secure,
  };
};
