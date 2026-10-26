/**
 * Browser-level proof of the boilerplate's claims:
 *   SSR, seeded hydration (0 RPC), search/pagination, TanStack Table,
 *   optimistic create/toggle/delete with rollback, the CSV server route,
 *   and selective SSR on /table.
 *
 * Usage: `pnpm e2e` against a running dev server (BASE_URL, default :5173).
 * Deployed URLs use the Access service token from .dev.vars.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { Effect, Layer } from "effect";
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http";
import { RpcClient, RpcSerialization } from "effect/rpc";
import AxeBuilder from "@axe-core/playwright";
import { chromium } from "playwright-core";
import { TasksRpcs } from "../src/shared/rpc.ts";
import { accessHeaders } from "./access-env.mjs";

const base = process.env.BASE_URL ?? "http://localhost:5173";
const access = accessHeaders(base);
const chrome =
  process.env.CHROME_PATH ??
  [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
  ].find((candidate) => fs.existsSync(candidate));

if (chrome === undefined) {
  throw new Error("Chrome not found; set CHROME_PATH to a Chrome/Chromium binary");
}

const health = await fetch(base, { headers: access }).catch(() => null);
if (health === null || health.status !== 200) {
  throw new Error(
    `No authorized server at ${base}; run \`pnpm dev\` (or set BASE_URL and .dev.vars)`,
  );
}

const protocol = RpcClient.layerProtocolHttp({
  url: `${base}/api/rpc`,
  transformClient: (client) =>
    Object.keys(access).length === 0
      ? client
      : HttpClient.mapRequest(client, HttpClientRequest.setHeaders(access)),
}).pipe(
  Layer.provide(FetchHttpClient.layer),
  Layer.provide(RpcSerialization.layerJson),
);
const rpc = (f) =>
  Effect.runPromise(
    Effect.gen(function* () {
      const client = yield* RpcClient.make(TasksRpcs);
      return yield* f(client);
    }).pipe(Effect.scoped, Effect.provide(protocol)),
  );

// Clean leftovers from an interrupted run; leave non-test rows alone.
const existing = await rpc((client) => client.ListTasks({}));
for (const task of existing.tasks) {
  if (task.title.startsWith("E2E ")) {
    const version = task.locked
      ? (
          await rpc((client) =>
            client.SetTaskLocked({ id: task.id, expectedVersion: task.version, locked: false }),
          )
        ).version
      : task.version;
    await rpc((client) => client.DeleteTask({ id: task.id, expectedVersion: version }));
  }
  if (task.id === "seed-normal" && task.done) {
    await rpc((client) =>
      client.ToggleTask({ id: task.id, expectedVersion: task.version }),
    );
  }
}

const initial = await rpc((client) => client.ListTasks({}));
assert.ok(initial.tasks.length > 0, "the demo needs a task; run db:seed");
assert.ok(
  initial.tasks.some((task) => task.id === "seed-locked"),
  "seed-locked is required for the rollback tests; run db:seed",
);
const lockedTitle = initial.tasks.find((task) => task.id === "seed-locked").title;
const initialTotal = initial.total;

const browser = await chromium.launch({ executablePath: chrome, headless: true });
const context = await browser.newContext({ extraHTTPHeaders: access });
const page = await context.newPage();
const pageErrors = [];
page.on("pageerror", (error) => pageErrors.push(error));

const rpcBodies = [];
page.on("request", (request) => {
  if (request.url().includes("/api/rpc")) rpcBodies.push(request.postData() ?? "");
});

// 1. SSR without JavaScript: the task titles are in the delivered HTML.
const noJs = await browser.newContext({
  javaScriptEnabled: false,
  extraHTTPHeaders: access,
});
const noJsPage = await noJs.newPage();
await noJsPage.goto(base, { waitUntil: "networkidle" });
const ssrHtml = await noJsPage.content();
assert.ok(ssrHtml.includes(lockedTitle), "SSR HTML must contain the locked demo task");
console.log("PASS ssr: D1 rows are in the no-JS HTML");
await noJs.close();

// 2. Hydration seeds the cache; mounting must not call ListTasks.
await page.goto(base, { waitUntil: "networkidle" });
await page
  .locator('[data-testid="task-title"]', { hasText: lockedTitle })
  .waitFor({ timeout: 10_000 });
assert.equal(
  rpcBodies.length,
  0,
  `hydration must not refetch ListTasks; saw ${rpcBodies.length} RPC request(s)`,
);
console.log("PASS hydration: 0 RPC requests on mount");

// A platform-stable DOM/ARIA snapshot of the form (pixel screenshots are
// intentionally not used: fonts and subpixel rendering differ across CI OSes).
// The due date defaults to "a week from today", so its value is masked: the
// snapshot is the form's structure, not today's date.
const ariaSnapshot = (await page.locator('[data-testid="create-form"]').ariaSnapshot()).replace(
  /(textbox "Due"): \d{4}-\d{2}-\d{2}/,
  "$1: <date>",
);
const ariaPath = new URL("../docs/form.aria.yml", import.meta.url);
if (process.env.UPDATE_ARIA === "1") {
  fs.writeFileSync(ariaPath, ariaSnapshot);
} else {
  assert.equal(
    ariaSnapshot.trim(),
    fs.readFileSync(ariaPath, "utf8").trim(),
    "the form ARIA snapshot changed; review it, then run UPDATE_ARIA=1 pnpm e2e",
  );
}
console.log("PASS aria snapshot: form structure");

// 3. Validation never reaches the RPC.
await page.fill('[data-testid="title"]', "");
await page.click('[data-testid="create-submit"]');
await page.locator('[data-testid="title-error"]').waitFor();
assert.equal(rpcBodies.length, 0, "validation failure must not call the RPC");
console.log("PASS form validation: Effect Schema error shown, no RPC");

// Slow every RPC response so the optimistic frame is observable.
await page.route(/\/api\/rpc\/?$/, async (route) => {
  const response = await route.fetch();
  await new Promise((resolve) => setTimeout(resolve, 700));
  await route.fulfill({ response });
});

// 4. Optimistic create.
const title = `E2E ${Date.now()}`;
await page.fill('[data-testid="title"]', title);
await page.fill('[data-testid="due"]', "2026-12-15");
await page.selectOption('[data-testid="priority"]', "high");
const rpcBeforeCreate = rpcBodies.length;
await page.click('[data-testid="create-submit"]');
await page.waitForTimeout(120);
assert.ok(
  (await page.locator('[data-testid="task-title"]', { hasText: title }).count()) > 0,
  "the new row must render optimistically before the server answers",
);
assert.equal(
  await page.inputValue('[data-testid="title"]'),
  "",
  "the form must clear with the optimistic row, not after the reload",
);
assert.equal(
  Number(await page.locator('[data-testid="task-count"]').innerText()),
  initialTotal + 1,
  "the total must increment with the optimistic row",
);
await page.waitForTimeout(900);
assert.equal(
  await page.locator(".sheet[data-switching]").count(),
  0,
  "refetching the same page after a write must not dim the list",
);
await page.waitForTimeout(1_600);
assert.equal(
  await page.locator('[data-testid="task-title"]', { hasText: title }).count(),
  1,
  "the provisional row must be replaced by the server row",
);
assert.ok(rpcBodies.length > rpcBeforeCreate, "CreateTask must trigger a ListTasks refetch");
assert.match(rpcBodies.slice(rpcBeforeCreate).join("\n"), /CreateTask/);
assert.match(rpcBodies.slice(rpcBeforeCreate).join("\n"), /ListTasks/);
console.log("PASS optimistic create + CreateTask/ListTasks invalidation");

const listRefetch = () =>
  page.waitForResponse(
    (response) =>
      response.url().includes("/api/rpc") &&
      (response.request().postData() ?? "").includes("ListTasks"),
  );

/**
 * Another client changes the row (lock, then unlock: same content, version
 * +2), so this tab's next write carries a stale version and the server
 * answers TaskConflict. That is the deterministic rollback path.
 */
const changeElsewhere = async (rowTitle) => {
  const { tasks } = await rpc((client) => client.ListTasks({ q: rowTitle }));
  const row = tasks.find((task) => task.title === rowTitle);
  const locked = await rpc((client) =>
    client.SetTaskLocked({ id: row.id, expectedVersion: row.version, locked: true }),
  );
  await rpc((client) =>
    client.SetTaskLocked({ id: row.id, expectedVersion: locked.version, locked: false }),
  );
};

// 5. Optimistic toggle success.
const createdRow = page.locator("li", { hasText: title });
const createdId = (await createdRow.getAttribute("data-testid")).slice("task-".length);
const createdToggle = createdRow.locator('[role="checkbox"]');
await createdToggle.click();
await page.waitForTimeout(120);
assert.equal(await createdToggle.isChecked(), true, "the toggle must render optimistically");
await page.waitForTimeout(2_500);
assert.equal(await createdToggle.isChecked(), true, "the server truth must keep the value");
console.log("PASS optimistic success: immediate + persisted");

// 6. Lock and unlock from the row. A locked row refuses toggle and delete.
const lockButton = page.locator(`[data-testid="lock-${createdId}"]`);
let refetch = listRefetch();
await lockButton.click();
await refetch;
assert.equal(await lockButton.getAttribute("aria-pressed"), "true");
assert.equal(await createdToggle.isDisabled(), true, "a locked row's checkbox is disabled");
assert.equal(
  await page.locator(`[data-testid="delete-${createdId}"]`).isDisabled(),
  true,
  "a locked row cannot be deleted",
);
const lockedOnServer = await rpc((client) => client.ListTasks({ q: title }));
assert.equal(lockedOnServer.tasks[0].locked, true, "the lock is persisted");
refetch = listRefetch();
await lockButton.click();
await refetch;
assert.equal(await lockButton.getAttribute("aria-pressed"), "false");
assert.equal(await createdToggle.isDisabled(), false, "unlocking re-enables the row");
console.log("PASS lock/unlock: persisted, locked row disabled, unlock restores");

// 7. Toggle rollback: a stale version is refused and the checkbox returns.
await changeElsewhere(title);
refetch = listRefetch();
await createdToggle.click();
await page.waitForTimeout(120);
assert.equal(await createdToggle.isChecked(), false, "the stale toggle renders optimistically");
await page.locator('[data-testid="error"]').waitFor({ timeout: 10_000 });
assert.match(await page.locator('[data-testid="error"]').innerText(), /changed/i);
await refetch;
assert.equal(await createdToggle.isChecked(), true, "a refused toggle must roll back");
console.log("PASS optimistic rollback: stale toggle reverts");

// 8. Delete rollback: a stale delete is refused and the row returns.
await changeElsewhere(title);
refetch = listRefetch();
await createdRow.locator('[data-testid^="delete-"]').click();
await page.locator('[data-testid^="confirm-delete-"]').click();
await page.waitForTimeout(120);
assert.equal(
  await page.locator('[data-testid="task-title"]', { hasText: title }).count(),
  0,
  "the stale delete must remove the row optimistically first",
);
await page.locator('[data-testid="error"]').waitFor({ timeout: 10_000 });
await refetch;
assert.equal(
  await page.locator('[data-testid="task-title"]', { hasText: title }).count(),
  1,
  "a refused delete must roll the row back",
);
console.log("PASS optimistic delete rollback: row returns");

// 8b. Optimistic delete, then the refetch it triggers. Waiting for that
// ListTasks matters: a write that overlaps a successful one rolls back to the
// refetched server page, not to a snapshot from before the success.
refetch = listRefetch();
await createdRow.locator('[data-testid^="delete-"]').click();
await page.locator('[data-testid^="confirm-delete-"]').click();
await page.waitForTimeout(120);
assert.equal(
  await page.locator('[data-testid="task-title"]', { hasText: title }).count(),
  0,
  "the delete must render optimistically",
);
await refetch;
assert.equal(
  await page.locator('[data-testid="task-title"]', { hasText: title }).count(),
  0,
  "the server page no longer has the row",
);
console.log("PASS optimistic delete + ListTasks invalidation");

// 9. URL search + Pacer debounce.
await page.fill('[data-testid="search"]', "Locked");
await page.waitForURL(/q=Locked/, { timeout: 5_000 });
await page.waitForTimeout(900);
assert.ok(
  (await page.locator('[data-testid="task-title"]').count()) >= 1,
  "the filtered page must show the locked task",
);
await page.fill('[data-testid="search"]', "");
await page.waitForURL((url) => !url.searchParams.has("q"), { timeout: 5_000 });
await page.waitForTimeout(900);
console.log("PASS search: URL-driven filter + Pacer debounce");

// 10. Server-side pagination through the URL.
await page.goto(`${base}/?pageSize=1&page=2`, { waitUntil: "networkidle" });
assert.match(await page.locator('[data-testid="page-info"]').innerText(), /Page 2/);
assert.equal(await page.locator('[data-testid="task-title"]').count(), 1);
console.log("PASS pagination: page 2 with pageSize=1");

// 11. An out-of-range page is clamped back to the last page. With
// pageSize=1 the last page is the row count, whatever rows the DB holds.
const { total: lastPage } = await rpc((client) => client.ListTasks({ pageSize: 1 }));
assert.ok(lastPage < 99, "the clamp test needs fewer than 99 rows");
await page.goto(`${base}/?pageSize=1&page=99`, { waitUntil: "networkidle" });
await page.waitForURL((url) => url.searchParams.get("page") === String(lastPage), {
  timeout: 5_000,
});
assert.match(
  await page.locator('[data-testid="page-info"]').innerText(),
  new RegExp(`Page ${lastPage} of ${lastPage}`),
);
console.log(`PASS pagination clamp: page=99 -> last page ${lastPage}`);

// 12. TanStack Table + Virtual on the selective-SSR route.
const tablePage = await context.newPage();
await tablePage.goto(`${base}/table?pageSize=50`, { waitUntil: "networkidle" });
await tablePage.locator('[data-testid="task-table"]').waitFor({ timeout: 10_000 });
assert.ok(
  (await tablePage.locator('[data-testid^="table-task-"]').count()) > 0,
  "the virtualized table must render rows",
);
console.log("PASS table: TanStack Table + Virtual");

// 12b. The table rows carry the same actions as the list: toggle and delete.
const tableToggle = tablePage.locator('[data-testid="table-task-seed-normal"] [role="checkbox"]');
const tableToggled = tablePage.waitForResponse(
  (response) =>
    response.url().includes("/api/rpc") &&
    (response.request().postData() ?? "").includes("ListTasks"),
);
await tableToggle.click();
await tableToggled;
assert.equal(await tableToggle.isChecked(), true, "the table toggle is persisted");
const tableUntoggled = tablePage.waitForResponse(
  (response) =>
    response.url().includes("/api/rpc") &&
    (response.request().postData() ?? "").includes("ListTasks"),
);
await tableToggle.click();
await tableUntoggled;
assert.equal(await tableToggle.isChecked(), false, "the table toggle reverts on a second click");
assert.equal(
  await tablePage.locator('[data-testid="table-task-seed-normal"] [data-testid="delete-seed-normal"]').count(),
  1,
  "table rows offer delete",
);
assert.equal(
  await tablePage.locator('[data-testid="table-task-seed-locked"] [data-testid="delete-seed-locked"]').isDisabled(),
  true,
  "a locked table row cannot be deleted",
);
await tablePage.close();
console.log("PASS table actions: toggle persists, delete offered, locked row frozen");

// The data-only route must not put the table in the server HTML.
const noJsTable = await browser.newContext({
  javaScriptEnabled: false,
  extraHTTPHeaders: access,
});
const noJsTablePage = await noJsTable.newPage();
await noJsTablePage.goto(`${base}/table`, { waitUntil: "networkidle" });
assert.ok(
  !(await noJsTablePage.content()).includes('data-testid="task-table"'),
  "ssr: data-only must keep the table client-rendered",
);
await noJsTable.close();
console.log("PASS selective SSR: /table is data-only");

// 13. The non-RPC server route.
const exported = await fetch(`${base}/api/export`, { headers: access });
assert.equal(exported.status, 200);
const csv = await exported.text();
assert.match(csv, /^id,title,due,priority,done,locked,createdAt/m);
assert.ok(csv.includes(lockedTitle), "the CSV must contain the user's rows");
console.log("PASS server route: /api/export CSV");

// 14. The telemetry sink accepts a capped beacon payload.
const telemetry = await fetch(`${base}/api/telemetry`, {
  method: "POST",
  headers: { ...access, "content-type": "application/json" },
  body: JSON.stringify({ kind: "e2e" }),
});
assert.equal(telemetry.status, 204);
console.log("PASS telemetry: 204");

// CSRF is request provenance: a browser-stamped cross-site or foreign-origin
// write is refused before auth; a machine client (no Origin, no Fetch
// Metadata — like the RPC client above) is let through to the Access check.
const write = (headers) =>
  fetch(`${base}/api/telemetry`, {
    method: "POST",
    headers: { ...access, "content-type": "application/json", ...headers },
    body: "{}",
  }).then((response) => response.status);
assert.equal(await write({ origin: "https://evil.example" }), 403, "foreign Origin");
assert.equal(await write({ "sec-fetch-site": "cross-site" }), 403, "cross-site fetch");
assert.equal(await write({ "sec-fetch-site": "same-site" }), 403, "same-site, other origin");
assert.equal(await write({ referer: "https://evil.example/x" }), 403, "foreign Referer");
assert.equal(await write({ "sec-fetch-site": "same-origin" }), 204, "same-origin");
assert.equal(await write({}), 204, "machine client");
console.log("PASS csrf: cross-site writes 403, same-origin and machine clients pass");

// 15. Browser accessibility gate (critical violations).
const a11y = await new AxeBuilder({ page })
  .withTags(["wcag2a", "wcag2aa"])
  .analyze();
const critical = a11y.violations.filter(
  (violation) => violation.impact === "critical",
);
assert.deepEqual(
  critical.map((violation) => violation.id),
  [],
  `critical a11y violations: ${JSON.stringify(critical, null, 2)}`,
);
console.log(`PASS a11y: ${a11y.violations.length} non-critical violation(s)`);

// 15b. Theme: the toggle stores the choice and the boot script restores it
// before paint on the next load.
const themePage = await context.newPage();
await themePage.goto(base, { waitUntil: "networkidle" });
const lightBackground = await themePage.evaluate(() => getComputedStyle(document.body).backgroundColor);
await themePage.click('[data-testid="theme-toggle"]');
await themePage.click('[data-testid="theme-dark"]');
assert.equal(await themePage.evaluate(() => document.documentElement.dataset.theme), "dark");
await themePage.reload({ waitUntil: "domcontentloaded" });
assert.equal(
  await themePage.evaluate(() => document.documentElement.dataset.theme),
  "dark",
  "the stored theme is applied on load",
);
const darkBackground = await themePage.evaluate(() => getComputedStyle(document.body).backgroundColor);
assert.notEqual(darkBackground, lightBackground, "dark changes the background token");
const darkA11y = await new AxeBuilder({ page: themePage }).withTags(["wcag2a", "wcag2aa"]).analyze();
assert.deepEqual(
  darkA11y.violations.filter((violation) => violation.impact === "critical").map((v) => v.id),
  [],
  "no critical a11y violations in dark mode",
);
await themePage.evaluate(() => localStorage.removeItem("theme"));
await themePage.close();
console.log("PASS theme: dark persists across reload, a11y holds");

// 16. A narrow viewport must not create horizontal overflow.
const mobile = await browser.newContext({
  viewport: { width: 390, height: 844 },
  extraHTTPHeaders: access,
});
const mobilePage = await mobile.newPage();
await mobilePage.goto(base, { waitUntil: "networkidle" });
await mobilePage.locator('[data-testid="title"]').waitFor();
assert.equal(
  await mobilePage.evaluate(
    () => document.documentElement.scrollWidth <= window.innerWidth + 1,
  ),
  true,
  "390px viewport must not overflow horizontally",
);
await mobile.close();
console.log("PASS mobile: 390px viewport, no horizontal overflow");

// 17. A second tab reloads after the first tab's mutation.
await page.goto(base, { waitUntil: "networkidle" });
const syncPage = await context.newPage();
await syncPage.goto(base, { waitUntil: "networkidle" });
await syncPage
  .locator('[data-testid="task-title"]', { hasText: lockedTitle })
  .waitFor({ timeout: 10_000 });
const syncTitle = `E2E Sync ${Date.now()}`;
await page.fill('[data-testid="title"]', syncTitle);
await page.click('[data-testid="create-submit"]');
await page
  .locator('[data-testid="task-title"]', { hasText: syncTitle })
  .waitFor({ timeout: 10_000 });
await syncPage
  .locator('[data-testid="task-title"]', { hasText: syncTitle })
  .waitFor({ timeout: 15_000 });
console.log("PASS multi-tab: BroadcastChannel invalidation");
await syncPage.close();

assert.deepEqual(pageErrors, [], `page errors: ${pageErrors.join("\n")}`);
await browser.close();
console.log("ALL PASS");
