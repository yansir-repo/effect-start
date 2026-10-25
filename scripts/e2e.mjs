/**
 * Browser-level proof of the four claims in the README:
 *   1. SSR renders D1 data with JavaScript disabled.
 *   2. Hydration seeds the Atom cache: no `ListTasks` on mount.
 *   3. A form submit is validated by Effect Schema and invalidates the query.
 *   4. A toggle is optimistic, and a locked task's failure rolls it back.
 *
 * Usage: `pnpm e2e` against a running dev server (BASE_URL, default :5173).
 * Chrome is used through playwright-core; set CHROME_PATH if it is not in the
 * usual macOS/Linux locations.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { Effect, Layer } from "effect";
import { FetchHttpClient } from "effect/http";
import { RpcClient, RpcSerialization } from "effect/rpc";
import { chromium } from "playwright-core";
import { TasksRpcs } from "../src/server/rpc.ts";

const base = process.env.BASE_URL ?? "http://localhost:5173";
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

const health = await fetch(base).catch(() => null);
if (health === null) {
  throw new Error(`No server at ${base}; run \`pnpm dev\` (or \`cf dev\`) first, or set BASE_URL`);
}

// Reset the seeded rows and remove leftovers from an interrupted run.
const protocol = RpcClient.layerProtocolHttp({ url: `${base}/api/rpc` }).pipe(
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
const existing = await rpc((client) => client.ListTasks());
for (const task of existing) {
  if (task.title.startsWith("E2E ")) {
    await rpc((client) => client.DeleteTask({ id: task.id }));
  }
  if (task.id === "seed-normal" && task.done) {
    await rpc((client) => client.ToggleTask({ id: task.id }));
  }
}

const initialTasks = await rpc((client) => client.ListTasks());
const initialCount = initialTasks.length;
assert.ok(initialTasks.length > 0, "the demo needs at least one task; run db:seed (or the remote seed SQL)");
assert.ok(
  initialTasks.some((task) => task.id === "seed-locked"),
  "seed-locked is required for the rollback tests; run db:seed (or the remote seed SQL)",
);
const lockedTitle = initialTasks.find((task) => task.id === "seed-locked").title;

const browser = await chromium.launch({ executablePath: chrome, headless: true });
const context = await browser.newContext();
const page = await context.newPage();
const pageErrors = [];
page.on("pageerror", (error) => pageErrors.push(error));

const rpcBodies = [];
page.on("request", (request) => {
  if (request.url().includes("/api/rpc")) rpcBodies.push(request.postData() ?? "");
});

// 1. SSR without JavaScript: the task titles are in the delivered HTML.
const noJs = await browser.newContext({ javaScriptEnabled: false });
const noJsPage = await noJs.newPage();
await noJsPage.goto(base, { waitUntil: "networkidle" });
const ssrHtml = await noJsPage.content();
assert.ok(ssrHtml.includes(lockedTitle), "SSR HTML must contain the locked demo task");
console.log("PASS ssr: D1 rows are in the no-JS HTML");
await noJs.close();

// 2. Hydration: the query cache is seeded, so mounting does not call ListTasks.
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

// A rejected input never reaches the RPC endpoint.
await page.fill('[data-testid="title"]', "");
await page.click('[data-testid="create-submit"]');
await page.locator('[data-testid="title-error"]').waitFor();
assert.equal(rpcBodies.length, 0, "validation failure must not call the RPC");
console.log("PASS form validation: Effect Schema error shown, no RPC");

// Slow every RPC response so the optimistic frame is observable, then let it through.
await page.route(/\/api\/rpc\/?$/, async (route) => {
  const response = await route.fetch();
  await new Promise((resolve) => setTimeout(resolve, 700));
  await route.fulfill({ response });
});

// 3. Form submission: creates a row, invalidates the query, and the list refreshes.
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
await page.waitForTimeout(2_500);
assert.equal(
  await page.locator('[data-testid="task-title"]', { hasText: title }).count(),
  1,
  "the provisional row must be replaced by the server row",
);
assert.ok(rpcBodies.length > rpcBeforeCreate, "CreateTask must trigger a ListTasks refetch");
assert.match(rpcBodies.slice(rpcBeforeCreate).join("\n"), /CreateTask/);
assert.match(rpcBodies.slice(rpcBeforeCreate).join("\n"), /ListTasks/);
console.log("PASS optimistic create + CreateTask/ListTasks invalidation");

// 4a. Optimistic success on the row just created (starts done=false).
const createdRow = page.locator("li", { hasText: title });
const createdToggle = createdRow.locator('input[type="checkbox"]');
await createdToggle.click();
await page.waitForTimeout(120);
assert.equal(
  await createdToggle.isChecked(),
  true,
  "the toggle must render optimistically",
);
await page.waitForTimeout(2_500);
assert.equal(
  await createdToggle.isChecked(),
  true,
  "the server truth must keep the optimistic value on success",
);
console.log("PASS optimistic success: immediate + persisted");

// 4b. Optimistic rollback: the locked task is refused by the server.
await page.click('[data-testid="toggle-seed-locked"]');
await page.waitForTimeout(120);
assert.equal(
  await page.locator('[data-testid="toggle-seed-locked"]').isChecked(),
  true,
  "the locked toggle must render optimistically first",
);
await page.locator('[data-testid="error"]').waitFor({ timeout: 10_000 });
assert.match(await page.locator('[data-testid="error"]').innerText(), /locked/i);
await page.waitForTimeout(800);
assert.equal(
  await page.locator('[data-testid="toggle-seed-locked"]').isChecked(),
  false,
  "a failed toggle must roll back",
);
console.log("PASS optimistic rollback: locked task reverts");

// 4c. Optimistic delete: the row disappears before the server answers.
const deleteButton = createdRow.locator("button");
await deleteButton.click();
await page.waitForTimeout(120);
assert.equal(
  await page.locator('[data-testid="task-title"]', { hasText: title }).count(),
  0,
  "the delete must render optimistically",
);
await page.waitForFunction(
  (deleted) =>
    ![...document.querySelectorAll('[data-testid="task-title"]')].some(
      (element) => element.textContent === deleted,
    ),
  title,
  { timeout: 10_000 },
);
console.log("PASS optimistic delete + ListTasks invalidation");

// 4d. A locked row cannot be deleted: optimistic removal rolls back.
await page.click('[data-testid="delete-seed-locked"]');
await page.waitForTimeout(120);
assert.equal(
  await page.locator('[data-testid="task-seed-locked"]').count(),
  0,
  "the locked delete must remove the row optimistically first",
);
await page.locator('[data-testid="error"]').waitFor({ timeout: 10_000 });
assert.match(await page.locator('[data-testid="error"]').innerText(), /locked/i);
await page.waitForTimeout(900);
assert.equal(
  await page.locator('[data-testid="task-seed-locked"]').count(),
  1,
  "a failed delete must roll the row back",
);
console.log("PASS optimistic delete rollback: locked row returns");

assert.deepEqual(pageErrors, [], `page errors: ${pageErrors.join("\n")}`);
await browser.close();
console.log("ALL PASS");
