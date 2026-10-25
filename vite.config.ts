import { cloudflare } from "@cloudflare/vite-plugin";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { defineConfig } from "vite";

/**
 * The Worker build is the Start SSR environment: the Cloudflare plugin turns
 * `@tanstack/react-start/server-entry` into the deployable Worker (`cf deploy`).
 */
export default defineConfig({
  plugins: [
    tanstackStart(),
    viteReact(),
    cloudflare({ viteEnvironment: { name: "ssr" } }),
  ],
});
