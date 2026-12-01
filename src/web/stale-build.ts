import { reloadOnce } from "./errors.ts";

/**
 * Runs first in `<head>`: a same-origin script or stylesheet that fails to
 * load means this document names files of another build (a deploy is
 * propagating, or the tab outlived its build), so reload once to get the
 * current one. Route chunks loaded later are TanStack Router's
 * (`lazyRouteComponent` reloads on a missing module); this covers what the
 * document itself references, which nothing else can (docs/adr/0009-two-builds-coexist.md).
 *
 * A failed load arrives in one of two shapes: an `error` event on the
 * `<script>`/`<link>` (the spec; Chrome, Firefox), or, for a module script in
 * WebKit, an `ErrorEvent` on `window` whose message is "Importing a module
 * script failed." and whose `filename` is the script (the same text TanStack
 * Router's `isModuleNotFoundError` matches). Any other error is not a load
 * failure and is ignored.
 *
 * The listener is `reloadOnce` itself, inlined from its source, so the
 * once-per-tab rule has one implementation; `reloadOnce` must stay free of
 * closures (it reads only `window`), which `stale-build.test.ts` checks by
 * running this script alone.
 */
export const staleAssetScript = `addEventListener("error",function(e){var t=e.target,u;if(t&&(t.tagName==="SCRIPT"||t.tagName==="LINK"))u=t.src||t.href;else if(/Importing a module script failed/.test(e.message||""))u=e.filename;if(u&&new URL(u,location.href).origin===location.origin)(${reloadOnce.toString()})("asset",u)},true)`;
