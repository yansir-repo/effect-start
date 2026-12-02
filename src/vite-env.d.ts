/// <reference types="vite/client" />

declare module "*.css?url" {
  const url: string;
  export default url;
}

/** The RPC contract hash, injected at build time (`vite.config.ts`). */
declare const __RPC_CONTRACT__: string;
/** The commit this build was made from (`vite.config.ts`). */
declare const __BUILD__: string;
