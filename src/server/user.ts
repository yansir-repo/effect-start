import { Context } from "effect";

/** Who is making the request: a person (email) or a machine (Access service token). */
export interface User {
  readonly id: string;
  readonly kind: "person" | "service";
}

/** Local `cf dev` has no Access; this is also the owner of the local seed rows. */
export const devUser: User = { id: "dev@local", kind: "person" };

export class CurrentUser extends Context.Service<CurrentUser, User>()(
  "effect-start/CurrentUser",
) {}
