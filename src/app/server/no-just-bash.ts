/**
 * `just-bash`, for a Worker that never runs it.
 *
 * Failure model: `agents/skills/runner` imports `Bash` and `defineCommand` from
 * the optional peer `just-bash` at the top level, and Think imports the runner,
 * so the Worker build fails on a package nothing here installs or calls (the
 * skill script runner is never enabled: `getSkillScriptRunner` is not
 * overridden, docs/adr/0013-think-chat-agent.md). `vite.config.ts` resolves the
 * import to this module, which refuses if anything ever calls it.
 *
 * Removal condition: cloudflare/agents issue 2842 (the runner imports `just-bash`
 * lazily, or Think stops importing the runner); then delete this file and its
 * alias.
 */
const unavailable = (): never => {
  throw Error("just-bash is not installed: the skill script runner is not enabled");
};

export const Bash = unavailable;
export const defineCommand = unavailable;
