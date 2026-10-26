import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

/**
 * Server-only code must never be in the browser bundle. This is checked on the
 * client environment's actual module graph after bundling, so it holds no
 * matter how the module got there (static, dynamic or re-exported import).
 * `src/server/tasks-fn.ts` is the one server module the client may contain:
 * Start's compiler replaces its handler with an RPC stub.
 */
const SERVER_ONLY: ReadonlyArray<RegExp> = [
  /^cloudflare:/,
  /\/src\/server\/(?!tasks-fn\.ts$)/,
  /\/node_modules\/.*\/(?:@effect\/sql-d1|@effect\/sql|jose)\//,
  /@tanstack\/react-start\/server/,
];

const clientBoundary = (): Plugin => ({
  name: "effect-start:client-boundary",
  applyToEnvironment: (environment) => environment.name === "client",
  generateBundle(_options, bundle) {
    const leaks = Object.values(bundle).flatMap((output) =>
      output.type === "chunk"
        ? output.moduleIds
            .filter((id) => SERVER_ONLY.some((pattern) => pattern.test(id)))
            .map((id) => `${output.fileName} ← ${id}`)
        : [],
    );
    if (leaks.length > 0) {
      this.error(`server-only modules in the client bundle:\n  ${leaks.join("\n  ")}`);
    }
  },
});

/**
 * The Worker build is the Start SSR environment: the Cloudflare plugin turns
 * `@tanstack/react-start/server-entry` into the deployable Worker (`cf deploy`).
 */
export default defineConfig({
  resolve: { tsconfigPaths: true },
  plugins: [
    tailwindcss(),
    tanstackStart(),
    viteReact(),
    cloudflare({ viteEnvironment: { name: "ssr" } }),
    clientBoundary(),
  ],
});
