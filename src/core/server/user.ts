import { Context } from "effect";

/**
 * Who is making the request: a person, by the email their sign-in provider
 * verified (`src/core/server/auth.ts`). `tasks.owner` holds it.
 */
export interface User {
  readonly id: string;
}

export class CurrentUser extends Context.Service<CurrentUser, User>()("effect-start/CurrentUser") {}
