/**
 * Browser-level proof of the boilerplate's claims:
 *   SSR, seeded hydration (0 RPC), search/pagination, TanStack Table,
 *   optimistic create/toggle/delete with rollback, the CSV server route,
 *   and selective SSR on /table.
 *
 * Usage: `vp run e2e` against a running dev server (BASE_URL, default :5173).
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
    `No authorized server at ${base}; run \`vp run dev\` (or set BASE_URL and .dev.vars)`,
  );
}

const protocol = RpcClient.layerProtocolHttp({
  url: `${base}/api/rpc`,
  transformClient: (client) =>
    Object.keys(access).length === 0
      ? client
      : HttpClient.mapRequest(client, HttpClientRequest.setHeaders(access)),
}).pipe(Layer.provide(FetchHttpClient.layer), Layer.provide(RpcSerialization.layerJson));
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
    await rpc((client) => client.ToggleTask({ id: task.id, expectedVersion: task.version }));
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
    "the form ARIA snapshot changed; review it, then run UPDATE_ARIA=1 vp run e2e",
  );
}
console.log("PASS aria snapshot: form structure");

// 3. Validation never reaches the RPC.
await page.fill('[data-testid="title"]', "");
await page.click('[data-testid="create-submit"]');
await page.locator('[data-testid="title-error"]').waitFor();
assert.equal(rpcBodies.length, 0, "validation failure must not call the RPC");
console.log("PASS form validation: Effect Schema error shown, no RPC");

/**
 * Assertions wait for a state, never for a duration: `eventually` re-checks a
 * condition until it holds (or fails after the timeout).
 */
const eventually = async (check, message, timeout = 10_000) => {
  const deadline = Date.now() + timeout;
  for (;;) {
    const ok = await Promise.resolve()
      .then(check)
      .catch(() => false);
    if (ok) return;
    if (Date.now() > deadline) throw new assert.AssertionError({ message });
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
};

const RPC = /\/api\/rpc\/?$/;

/**
 * The RPC gate. While closed, every RPC response is held until the test
 * releases it, so "the request is in flight" is a state the test controls:
 * optimistic UI is asserted while a write is held, rollback/confirmation after
 * it is released, and the refetch it triggers is held and released the same
 * way. Nothing depends on how fast the machine or the server is.
 */
const gate = async (target) => {
  const held = [];
  const waiters = [];
  let closed = false;
  const notify = () => {
    for (const waiter of [...waiters]) {
      const index = held.findIndex((entry) => entry.tag === waiter.tag);
      if (index !== -1) {
        waiters.splice(waiters.indexOf(waiter), 1);
        waiter.resolve(held.splice(index, 1)[0]);
      }
    }
  };
  await target.route(RPC, async (route) => {
    if (!closed) return route.continue();
    const tag = JSON.parse(route.request().postData() ?? "{}").tag;
    const response = await route.fetch();
    await new Promise((release) => {
      held.push({ tag, release });
      notify();
    });
    await route.fulfill({ response });
  });
  /** Resolves with the held request once one with this tag arrives. */
  const next = (tag) =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`no ${tag} request arrived`)), 10_000);
      waiters.push({ tag, resolve: (entry) => (clearTimeout(timer), resolve(entry)) });
      notify();
    });
  return {
    close: () => {
      closed = true;
    },
    open: () => {
      closed = false;
      for (const entry of held.splice(0)) entry.release();
    },
    next,
    /** Wait for a request with this tag, run `whileHeld`, then deliver its response. */
    hold: async (tag, whileHeld = async () => {}) => {
      const entry = await next(tag);
      await whileHeld();
      entry.release();
    },
  };
};

const rpcGate = await gate(page);
rpcGate.close();

const titled = (text) => page.locator('[data-testid="task-title"]', { hasText: text });

// 4. Optimistic create: the row, the cleared form and the total appear while
// CreateTask is held; the refetch it triggers does not dim the list; the
// server row then replaces the provisional one.
const title = `E2E ${Date.now()}`;
await page.fill('[data-testid="title"]', title);
await page.fill('[data-testid="due"]', "2026-12-15");
await page.selectOption('[data-testid="priority"]', "high");
await page.click('[data-testid="create-submit"]');
await rpcGate.hold("CreateTask", async () => {
  await eventually(async () => (await titled(title).count()) === 1, "the provisional row renders");
  assert.equal(await page.inputValue('[data-testid="title"]'), "", "the form clears with it");
  assert.equal(
    Number(await page.locator('[data-testid="task-count"]').innerText()),
    initialTotal + 1,
    "the total increments with it",
  );
  assert.equal(await page.locator('[data-testid^="task-tmp:"]').count(), 1, "it is provisional");
});
await rpcGate.hold("ListTasks", async () => {
  assert.equal(
    await page.locator("[data-switching]").count(),
    0,
    "refetching the same page after a write must not dim the list",
  );
});
await eventually(
  async () =>
    (await page.locator('[data-testid^="task-tmp:"]').count()) === 0 &&
    (await titled(title).count()) === 1,
  "the server row replaces the provisional one",
);
console.log("PASS optimistic create + CreateTask/ListTasks invalidation");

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

const createdRow = page.locator("li", { hasText: title });
const createdId = (await createdRow.getAttribute("data-testid")).slice("task-".length);
const createdToggle = createdRow.locator('[data-testid^="toggle-"]');
const checked = (expected) => async () => (await createdToggle.isChecked()) === expected;

// 5. Optimistic toggle: checked while ToggleTask is held, and still after the
// refetch.
await createdToggle.click();
await rpcGate.hold("ToggleTask", () => eventually(checked(true), "the toggle renders at once"));
await rpcGate.hold("ListTasks");
await eventually(checked(true), "the server truth keeps the value");
console.log("PASS optimistic success: immediate + persisted");

// 6. Lock and unlock from the row. A locked row refuses toggle and delete.
const lockButton = page.locator(`[data-testid="lock-${createdId}"]`);
const pressed = (value) => async () => (await lockButton.getAttribute("aria-pressed")) === value;
await lockButton.click();
await rpcGate.hold("SetTaskLocked", () => eventually(pressed("true"), "the lock renders at once"));
await rpcGate.hold("ListTasks");
await eventually(pressed("true"), "the lock is kept");
assert.equal(await createdToggle.isDisabled(), true, "a locked row's checkbox is disabled");
assert.equal(
  await page.locator(`[data-testid="delete-${createdId}"]`).isDisabled(),
  true,
  "a locked row cannot be deleted",
);
const lockedOnServer = await rpc((client) => client.ListTasks({ q: title }));
assert.equal(lockedOnServer.tasks[0].locked, true, "the lock is persisted");
await lockButton.click();
await rpcGate.hold("SetTaskLocked");
await rpcGate.hold("ListTasks");
await eventually(pressed("false"), "the unlock is kept");
assert.equal(await createdToggle.isDisabled(), false, "unlocking re-enables the row");
console.log("PASS lock/unlock: persisted, locked row disabled, unlock restores");

// 7. Toggle rollback: a stale version is refused; the checkbox returns as soon
// as the refusal arrives, and the refetch confirms it.
await changeElsewhere(title);
await createdToggle.click();
await rpcGate.hold("ToggleTask", () =>
  eventually(checked(false), "the stale toggle renders optimistically"),
);
await eventually(checked(true), "a refused toggle rolls back");
await eventually(
  async () => /changed/i.test(await page.locator('[data-testid="error"]').innerText()),
  "the conflict is explained",
);
await rpcGate.hold("ListTasks");
await eventually(checked(true), "the refetched page agrees");
console.log("PASS optimistic rollback: stale toggle reverts");

// 8. Delete rollback: a stale delete is refused and the row returns.
await changeElsewhere(title);
await createdRow.locator('[data-testid^="delete-"]').click();
await page.locator('[data-testid^="confirm-delete-"]').click();
await rpcGate.hold("DeleteTask", () =>
  eventually(async () => (await titled(title).count()) === 0, "the row is removed at once"),
);
await eventually(async () => (await titled(title).count()) === 1, "a refused delete rolls back");
await rpcGate.hold("ListTasks");
await eventually(async () => (await titled(title).count()) === 1, "the refetched page agrees");
console.log("PASS optimistic delete rollback: row returns");

// 8b. Optimistic delete, confirmed by the refetch.
await createdRow.locator('[data-testid^="delete-"]').click();
await page.locator('[data-testid^="confirm-delete-"]').click();
await rpcGate.hold("DeleteTask", () =>
  eventually(async () => (await titled(title).count()) === 0, "the delete renders at once"),
);
await rpcGate.hold("ListTasks");
await eventually(async () => (await titled(title).count()) === 0, "the server page has no row");
console.log("PASS optimistic delete + ListTasks invalidation");

rpcGate.open();

// 9. URL search + Pacer debounce.
await page.fill('[data-testid="search"]', "Locked");
await page.waitForURL(/q=Locked/, { timeout: 5_000 });
await eventually(async () => {
  const titles = await page.locator('[data-testid="task-title"]').allInnerTexts();
  return titles.length >= 1 && titles.every((text) => /locked/i.test(text));
}, "the server filter narrows the page to matching rows");
await page.fill('[data-testid="search"]', "");
await page.waitForURL((url) => !url.searchParams.has("q"), { timeout: 5_000 });
await eventually(
  async () => (await page.locator('[data-testid="task-title"]').count()) === initialTotal,
  "clearing the search restores the full page",
);
console.log("PASS search: URL-driven filter + debounced commit");

// 9b. Back after two searches stays on the first one: a URL change is the
// filter state, so the text box follows it and never navigates it back.
const search = page.locator('[data-testid="search"]');
await search.fill("Locked");
await page.waitForURL((url) => url.searchParams.get("q") === "Locked", { timeout: 5_000 });
await search.fill("seed");
await page.waitForURL((url) => url.searchParams.get("q") === "seed", { timeout: 5_000 });
await page.goBack();
await eventually(
  async () =>
    new URL(page.url()).searchParams.get("q") === "Locked" &&
    (await search.inputValue()) === "Locked",
  "Back shows the previous search in the URL and the text box",
);
// Back is settled only when its page has rendered; the URL must still hold
// after that (a value-reconciling debounce would navigate forward again).
await eventually(async () => {
  const titles = await page.locator('[data-testid="task-title"]').allInnerTexts();
  return titles.length >= 1 && titles.every((text) => /locked/i.test(text));
}, "the Back page renders the first search's rows");
await page.goForward();
await eventually(
  async () =>
    new URL(page.url()).searchParams.get("q") === "seed" && (await search.inputValue()) === "seed",
  "Forward restores the second search",
);
await page.goBack();
await page.goBack();
await eventually(
  async () => !new URL(page.url()).searchParams.has("q") && (await search.inputValue()) === "",
  "Back to the unfiltered page clears the text box",
);
assert.equal(new URL(page.url()).searchParams.get("q"), null, "Back is not undone");
console.log("PASS search history: Back/Forward own the text box");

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
const tableToggle = tablePage.locator(
  '[data-testid="table-task-seed-normal"] [data-testid="toggle-seed-normal"]',
);
const tableToggled = tablePage.waitForResponse(
  (response) =>
    response.url().includes("/api/rpc") &&
    (response.request().postData() ?? "").includes("ListTasks"),
);
await tableToggle.click();
await tableToggled;
await eventually(async () => await tableToggle.isChecked(), "the table toggle is persisted");
const tableUntoggled = tablePage.waitForResponse(
  (response) =>
    response.url().includes("/api/rpc") &&
    (response.request().postData() ?? "").includes("ListTasks"),
);
await tableToggle.click();
await tableUntoggled;
await eventually(
  async () => !(await tableToggle.isChecked()),
  "the table toggle reverts on a second click",
);
assert.equal(
  await tablePage
    .locator('[data-testid="table-task-seed-normal"] [data-testid="delete-seed-normal"]')
    .count(),
  1,
  "table rows offer delete",
);
assert.equal(
  await tablePage
    .locator('[data-testid="table-task-seed-locked"] [data-testid="delete-seed-locked"]')
    .isDisabled(),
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
const a11y = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
const critical = a11y.violations.filter((violation) => violation.impact === "critical");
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
const lightBackground = await themePage.evaluate(
  () => getComputedStyle(document.body).backgroundColor,
);
await themePage.click('[data-testid="theme-toggle"]');
await themePage.click('[data-testid="theme-dark"]');
assert.equal(await themePage.evaluate(() => document.documentElement.dataset.theme), "dark");
await themePage.reload({ waitUntil: "domcontentloaded" });
assert.equal(
  await themePage.evaluate(() => document.documentElement.dataset.theme),
  "dark",
  "the stored theme is applied on load",
);
const darkBackground = await themePage.evaluate(
  () => getComputedStyle(document.body).backgroundColor,
);
assert.notEqual(darkBackground, lightBackground, "dark changes the background token");
const darkA11y = await new AxeBuilder({ page: themePage })
  .withTags(["wcag2a", "wcag2aa"])
  .analyze();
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
  await mobilePage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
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

// Leave the data as found: remove this run's rows.
const leftovers = await rpc((client) => client.ListTasks({ q: "E2E", pageSize: 100 }));
for (const task of leftovers.tasks.filter((task) => task.title.startsWith("E2E "))) {
  await rpc((client) => client.DeleteTask({ id: task.id, expectedVersion: task.version }));
}

assert.deepEqual(pageErrors, [], `page errors: ${pageErrors.join("\n")}`);
await browser.close();
console.log("ALL PASS");
