import fs from "node:fs";
import { fileURLToPath } from "node:url";

const DEV_VARS = fileURLToPath(new URL("../.dev.vars", import.meta.url));

export const isLocal = (base) => {
  try {
    const host = new URL(base).hostname;
    return host === "localhost" || host === "127.0.0.1" || host === "::1";
  } catch {
    return false;
  }
};

/** The gitignored `.dev.vars` (a developer machine), or `{}` where there is none (CI). */
const devVars = () => {
  if (!fs.existsSync(DEV_VARS)) return {};
  const vars = {};
  for (const line of fs.readFileSync(DEV_VARS, "utf8").split("\n")) {
    const match = /^\s*([A-Z0-9_]+)\s*=\s*(.*)$/.exec(line);
    if (match?.[1]) vars[match[1]] = (match[2] ?? "").trim().replace(/^["']|["']$/g, "");
  }
  return vars;
};

/** A variable from the environment (CI secrets) when set, else from `.dev.vars`. */
export const devVar = (name) => {
  const value = process.env[name] || devVars()[name];
  if (!value) throw new Error(`${name} is missing: set it in the environment or .dev.vars`);
  return value;
};
