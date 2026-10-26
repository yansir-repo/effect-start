import { access, base, PREFIX, removeRows, rpc } from "./env.ts";

/** The server is up and authorized, the demo rows exist, and no earlier run left rows behind. */
export default async function globalSetup() {
  const health = await fetch(base, { headers: access }).catch(() => null);
  if (health === null || health.status !== 200) {
    throw new Error(
      `No authorized server at ${base}; run \`vp run dev\` (or set BASE_URL and .dev.vars)`,
    );
  }
  const { tasks } = await rpc((client) => client.ListTasks({}));
  if (!tasks.some((task) => task.id === "seed-locked")) {
    throw new Error("seed-locked is required (SSR and table checks); run `vp run db:seed`");
  }
  await removeRows(PREFIX.trim());
}
