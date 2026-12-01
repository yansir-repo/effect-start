import { Effect, Schema } from "effect";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { env } from "cloudflare:workers";
import { devUser, type User } from "./user.ts";

/**
 * Cloudflare Access at the edge already rejects anonymous browsers; this is the
 * Worker-side check that turns the forwarded JWT into a `User`. Local `cf dev`
 * has no Access, so it is the explicit development fallback.
 */
export class AccessDenied extends Schema.TaggedError<AccessDenied>()("AccessDenied", {
  message: Schema.String,
}) {}

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

const isLocal = (request: Request): boolean => LOCAL_HOSTS.has(new URL(request.url).hostname);

const jwksCache = new Map<string, ReturnType<typeof createRemoteJWKSet>>();

const jwksFor = (team: string) => {
  const cached = jwksCache.get(team);
  if (cached !== undefined) return cached;
  const next = createRemoteJWKSet(new URL(`https://${team}/cdn-cgi/access/certs`));
  jwksCache.set(team, next);
  return next;
};

/** A person's JWT carries `email`; a service token's carries `common_name`. */
const Identity = Schema.Union([
  Schema.Struct({ email: Schema.NonEmptyString }),
  Schema.Struct({ common_name: Schema.NonEmptyString }),
]);

const toUser = (identity: typeof Identity.Type): User =>
  "email" in identity
    ? { id: identity.email, kind: "person" }
    : { id: `service:${identity.common_name}`, kind: "service" };

export const requireUser = (request: Request): Effect.Effect<User, AccessDenied> => {
  if (isLocal(request) && env.DEV_AUTH === "1") return Effect.succeed(devUser);
  const token = request.headers.get("cf-access-jwt-assertion");
  if (token === null) {
    return Effect.fail(new AccessDenied({ message: "Missing Cloudflare Access JWT" }));
  }
  return Effect.tryPromise({
    try: () =>
      jwtVerify(token, jwksFor(env.ACCESS_TEAM_DOMAIN), {
        issuer: `https://${env.ACCESS_TEAM_DOMAIN}`,
        audience: env.ACCESS_AUD,
      }),
    catch: () => new AccessDenied({ message: "Invalid Cloudflare Access JWT" }),
  }).pipe(
    Effect.flatMap(({ payload }) => Schema.decodeUnknownEffect(Identity)(payload)),
    Effect.mapError((error) =>
      error instanceof AccessDenied
        ? error
        : new AccessDenied({ message: "Access JWT has neither email nor common_name" }),
    ),
    Effect.map(toUser),
  );
};
