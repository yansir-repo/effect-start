import { reloadOnce } from "./reload.ts";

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
 * A failed load is not yet a missing file: leaving the page aborts the loads
 * in flight, and WebKit reports those aborts as failures too, before
 * `beforeunload`. So the guard asks the server: a `HEAD` for the file, and
 * only a 404 (this build has no such file) reloads. An abort while leaving
 * aborts that `HEAD` as well, and nothing happens. The question waits for the
 * next frame and is not asked once the page signalled it is leaving
 * (`beforeunload`/`pagehide`): a request cancelled by the unload is itself
 * reported as an error in WebKit.
 *
 * The listener is `reloadOnce` itself, inlined from its source, so the
 * once-per-tab rule has one implementation; `reloadOnce` must stay free of
 * closures (it reads only `window`), which `stale-build.test.ts` checks by
 * running this script alone.
 */
export const staleAssetScript = `(function(){var leaving=false;function leave(){leaving=true}addEventListener("beforeunload",leave);addEventListener("pagehide",leave);addEventListener("error",function(e){var t=e.target,u;if(t&&(t.tagName==="SCRIPT"||t.tagName==="LINK"))u=t.src||t.href;else if(/Importing a module script failed/.test(e.message||""))u=e.filename;if(!u||new URL(u,location.href).origin!==location.origin)return;requestAnimationFrame(function(){if(leaving)return;fetch(u,{method:"HEAD",cache:"no-store"}).then(function(r){if(r.status===404)(${reloadOnce.toString()})("asset",u)},function(){})})},true)})()`;
