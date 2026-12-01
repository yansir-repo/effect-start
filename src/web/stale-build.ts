import { reloadOnce } from "./errors.ts";

/**
 * Runs first in `<head>`: a same-origin script or stylesheet that fails to
 * load means this document names files of another build (a deploy is
 * propagating, or the tab outlived its build), so reload once to get the
 * current one. Route chunks loaded later are TanStack Router's
 * (`lazyRouteComponent` reloads on a missing module); this covers what the
 * document itself references, which nothing else can (docs/adr/0009-two-builds-coexist.md).
 *
 * The listener is `reloadOnce` itself, inlined from its source, so the
 * once-per-tab rule has one implementation; `reloadOnce` must stay free of
 * closures (it reads only `window`), which `stale-build.test.ts` checks by
 * running this script alone.
 */
export const staleAssetScript = `addEventListener("error",function(e){var t=e.target;if(!t||(t.tagName!=="SCRIPT"&&t.tagName!=="LINK"))return;var u=t.src||t.href;if(u&&new URL(u,location.href).origin===location.origin)(${reloadOnce.toString()})("asset",u)},true)`;
