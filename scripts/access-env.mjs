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

/** Access service-token headers for deployed requests; empty locally. */
export const accessHeaders = (base) => {
  if (isLocal(base)) return {};
  if (!fs.existsSync(DEV_VARS)) {
    throw new Error(
      "Deployed requests need CF_ACCESS_CLIENT_ID / CF_ACCESS_CLIENT_SECRET in .dev.vars",
    );
  }
  const vars = {};
  for (const line of fs.readFileSync(DEV_VARS, "utf8").split("\n")) {
    const match = /^\s*([A-Z0-9_]+)\s*=\s*(.*)$/.exec(line);
    if (match?.[1]) vars[match[1]] = (match[2] ?? "").trim().replace(/^["']|["']$/g, "");
  }
  const id = vars.CF_ACCESS_CLIENT_ID;
  const secret = vars.CF_ACCESS_CLIENT_SECRET;
  if (!id || !secret) {
    throw new Error("CF_ACCESS_CLIENT_ID / CF_ACCESS_CLIENT_SECRET missing in .dev.vars");
  }
  return {
    "CF-Access-Client-Id": id,
    "CF-Access-Client-Secret": secret,
  };
};
