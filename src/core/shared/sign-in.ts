/**
 * Where a sign-in form's redirect may go: the provider's authorization
 * origin. The sign-in form posts to this origin's `/login/google`, which
 * redirects there, and Chrome checks a form submission's redirects against
 * CSP `form-action` too (`src/start.ts`), so the CSP names it. One provider,
 * one origin (docs/adr/0012-better-auth.md).
 */
export const SIGN_IN_ORIGINS = ["https://accounts.google.com"] as const;
