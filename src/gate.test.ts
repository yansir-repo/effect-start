import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import config, { JUDGMENTS, LOCAL_ONLY_JUDGMENTS } from "../vite.config.ts";

/**
 * The gate's shape, stated as properties of the task table in `vite.config.ts`
 * rather than as a copy of it. Each property is a failure this repository
 * actually had:
 *
 *  - a push passed what CI then failed (a judgment outside `pre-push`);
 *  - a deploy shipped nothing, because a `vp` command between the build and
 *    the upload loaded the config, and the Cloudflare plugin cleared
 *    `.cloudflare/output`;
 *  - a deploy dry-run passed on a stale build.
 *
 * (Under Vitest the config builds no framework plugins, so importing it here
 * does not clear anything.)
 */
type Task = {
  readonly command: string | ReadonlyArray<string>;
  readonly dependsOn?: ReadonlyArray<string>;
};
const tasks = (config as unknown as { run: { tasks: Record<string, Task> } }).run.tasks;

const commands = (name: string): ReadonlyArray<string> => {
  const task = tasks[name];
  if (task === undefined) throw new Error(`vite.config.ts declares no "${name}" task`);
  return [task.command].flat();
};

const invoked = (command: string): ReadonlyArray<string> =>
  [...command.matchAll(/\bvp run ([\w:-]+)/g)].map((match) => match[1] ?? "");

/** Every task one run of `name` executes, itself included. */
const reach = (name: string, seen = new Set<string>()): Set<string> => {
  if (seen.has(name)) return seen;
  seen.add(name);
  for (const next of [...(tasks[name]?.dependsOn ?? []), ...commands(name).flatMap(invoked)]) {
    reach(next, seen);
  }
  return seen;
};

/** A command that loads `vite.config.ts` (and so the Cloudflare plugin). */
const loadsConfig = (command: string) => /^\s*vp\b/.test(command);

describe("the gate", () => {
  it("every `vp run` a task names exists", () => {
    for (const name of Object.keys(tasks)) expect(() => reach(name)).not.toThrow();
  });

  it("ci runs every judgment, then builds, judges the build, then smokes it", () => {
    const ci = reach("ci");
    for (const judgment of JUDGMENTS) expect(ci.has(judgment)).toBe(true);
    const steps = commands("ci");
    expect(steps[0]).toBe("vp build");
    expect(steps.at(-1)).toBe("node scripts/worker-smoke.mjs");
    // Between them only scripts that read the build output: no `vp`, no deploy.
    for (const step of steps.slice(1, -1)) expect(step).toMatch(/^node scripts\/[\w-]+\.mjs$/);
    expect(steps).toContain("node scripts/bundle-budget.mjs");
  });

  it("a push judges everything CI judges, and the Effect scanner CI cannot run", () => {
    const pushed = reach("pre-push");
    const missing = [...reach("ci")].filter((name) => !pushed.has(name));
    expect(missing).toEqual([]);
    for (const judgment of LOCAL_ONLY_JUDGMENTS) expect(pushed.has(judgment)).toBe(true);
  });

  it("nothing loads the config between a build and what reads its output", () => {
    for (const name of ["ci", "verify"]) {
      const steps = commands(name);
      const built = steps.findIndex((step) => step === "vp build" || invoked(step).includes("ci"));
      expect(built, `${name} builds`).toBeGreaterThanOrEqual(0);
      expect(steps.slice(built + 1).filter(loadsConfig), `${name} after its build`).toEqual([]);
    }
  });

  it("verify's dry-run checks the build verify just made", () => {
    const steps = commands("verify");
    expect(steps.at(-1)).toBe("node scripts/deploy.mjs production --dry-run");
    expect(invoked(steps.at(-2) ?? "")).toEqual(["ci"]);
  });

  it("no task deploys: deploys run only in the deploy workflow, and only dry here", () => {
    for (const name of Object.keys(tasks)) {
      for (const step of commands(name)) {
        expect(step, name).not.toMatch(/\bcf deploy\b/);
        if (step.includes("deploy.mjs")) expect(step, name).toMatch(/--dry-run/);
      }
    }
  });

  it("production deploys only after the checks and staging passed, from one snapshotted build (ADR 0010)", () => {
    const workflow = readFileSync(
      new URL("../.github/workflows/verify.yml", import.meta.url),
      "utf8",
    );
    const job = workflow.slice(workflow.indexOf("\n  deploy:"));
    const order = [
      "vp run check:skew",
      "vp run ci",
      "node scripts/deploy.mjs staging",
      "verify-deployed.mjs staging",
      "playwright test",
      "node scripts/deploy.mjs production",
      "verify-deployed.mjs production",
    ].map((step) => [step, job.indexOf(step)] as const);
    for (const [step, at] of order) expect(at, `deploy job runs ${step}`).toBeGreaterThan(0);
    const positions = order.map(([, at]) => at);
    expect(positions, "in this order").toEqual([...positions].sort((a, b) => a - b));
    // One build: snapshotted right after it is made, before anything deploys;
    // the checks may load the config (it clears .cloudflare/output) because
    // every deploy reads the snapshot, and the build the checks judged must be
    // that snapshot byte for byte.
    const build = job.indexOf("pnpm exec vp build");
    const snapshot = job.indexOf("EFFECT_START_OUTPUT=$RUNNER_TEMP/build");
    expect(build, "builds once").toBeGreaterThan(0);
    expect(job.indexOf("pnpm exec vp build", build + 1), "and only once").toBe(-1);
    expect(snapshot).toBeGreaterThan(build);
    expect(snapshot).toBeLessThan(job.indexOf("node scripts/deploy.mjs staging"));
    expect(job).toContain('diff -rq "$EFFECT_START_OUTPUT" .cloudflare/output');
    // Production waits for both lanes.
    expect(job.indexOf("wait $checks")).toBeLessThan(
      job.indexOf("node scripts/deploy.mjs production"),
    );
    expect(job).toContain('[ "$staging" -eq 0 ] && [ "$checked" -eq 0 ]');
  });
});
