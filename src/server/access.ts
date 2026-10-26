import { createRemoteJWKSet, jwtVerify } from "jose";
import { env } from "cloudflare:workers";
import { devUser, type User } from "./user.ts";

/**
 * Cloudflare Access at the edge already rejects anonymous browsers; this is the
 * Worker-side check that turns the forwarded JWT into an owner. Local `cf dev`
 * has no Access, so it is the explicit development fallback.
 */
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

const isLocal = (request: Request): boolean =>
  LOCAL_HOSTS.has(new URL(request.url).hostname);

const denied = (message: string): Promise<never> =>
  Promise.reject({ _tag: "AccessError", message });

const jwksCache = new Map<string, ReturnType<typeof createRemoteJWKSet>>();

const jwksFor = (team: string) => {
  const cached = jwksCache.get(team);
  if (cached !== undefined) return cached;
  const next = createRemoteJWKSet(new URL(`https://${team}/cdn-cgi/access/certs`));
  jwksCache.set(team, next);
  return next;
};

export const requireUser = (request: Request): Promise<User> => {
  if (isLocal(request) && env.DEV_AUTH === "1") return Promise.resolve(devUser);
  const token = request.headers.get("cf-access-jwt-assertion");
  if (token === null) {
    return denied("Missing Cloudflare Access JWT");
  }
  return jwtVerify(token, jwksFor(env.ACCESS_TEAM_DOMAIN), {
    issuer: `https://${env.ACCESS_TEAM_DOMAIN}`,
    audience: env.ACCESS_AUD,
  }).then(({ payload }) => {
    const claims = payload as { readonly email?: unknown; readonly common_name?: unknown };
    if (typeof claims.email === "string" && claims.email !== "") {
      return { id: claims.email, kind: "person" } as const;
    }
    if (typeof claims.common_name === "string" && claims.common_name !== "") {
      return { id: `service:${claims.common_name}`, kind: "service" } as const;
    }
    return denied("Access JWT has neither email nor common_name");
  });
};
