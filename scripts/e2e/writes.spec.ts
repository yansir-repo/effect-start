import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";

/**
 * Writes, each on its own row, at `/?q=<tag>` so the page holds only this
 * test's rows. Nothing is optimistic (docs/adr/0011-effect-stays-on-the-server.md):
 * the page shows only what the server answered. The RPC gate holds every
 * response, so "the write is in flight" and "the page is reloading" are states
 * the test controls: while a write is held its row is busy and its controls
 * wait; once the reload is delivered the page shows the server's row.
 */
const row = (page: Page, id: string) => page.getByTestId(`task-${id}`);
const toggle = (page: Page, id: string) => page.getByTestId(`toggle-${id}`);
const remove = async (page: Page, id: string) => {
  await page.getByTestId(`delete-${id}`).click();
  await page.getByTestId(`confirm-delete-${id}`).click();
};

test("create: the form waits for the server; the server's row appears with the reload", async ({
  page,
  rows,
  gate,
  ready,
  titled,
}) => {
  await rows.create("anchor");
  await ready(`/?q=${encodeURIComponent(rows.tag)}`);
  await expect(page.getByTestId("task-count")).toHaveText("1");
  gate.close();

  const title = `${rows.tag} created`;
  await page.getByTestId("title").fill(title);
  await page.getByTestId("due").fill("2026-12-15");
  await page.getByTestId("priority").selectOption("high");
  await page.getByTestId("create-submit").click();
  await gate.hold("CreateTask", async () => {
    await expect(page.getByTestId("create-submit"), "the form waits").toBeDisabled();
    await expect(titled(title), "nothing is shown before the server answers").toHaveCount(0);
  });
  await gate.hold("ListTasks", async () => {
    await expect(
      page.locator("[data-switching]"),
      "reloading the same page after a write must not dim the list",
    ).toHaveCount(0);
  });
  await expect(titled(title)).toHaveCount(1);
  await expect(page.getByTestId("task-count")).toHaveText("2");
  await expect(page.getByTestId("title"), "the form clears on success").toHaveValue("");
});

test("toggle: the row is busy until the reloaded page shows the server's row", async ({
  page,
  rows,
  gate,
  ready,
}) => {
  const task = await rows.create("toggle");
  await ready(`/?q=${encodeURIComponent(rows.tag)}`);
  gate.close();

  await toggle(page, task.id).click();
  await gate.hold("ToggleTask", async () => {
    await expect(row(page, task.id)).toHaveAttribute("aria-busy", "true");
    await expect(toggle(page, task.id), "a second write waits for the first").toBeDisabled();
    await expect(
      toggle(page, task.id),
      "nothing is shown before the server answers",
    ).not.toBeChecked();
  });
  await gate.hold("ListTasks", () => expect(toggle(page, task.id)).toBeDisabled());
  await expect(toggle(page, task.id)).toBeChecked();
  await expect(row(page, task.id)).not.toHaveAttribute("aria-busy");
  await expect.poll(() => rows.read(task.id).then((server) => server?.done)).toBe(true);

  // The reloaded row carries the new version: the next write is not a conflict.
  gate.open();
  await toggle(page, task.id).click();
  await expect(toggle(page, task.id)).not.toBeChecked();
  await expect(page.getByTestId("error")).toHaveCount(0);
  await expect
    .poll(() => rows.read(task.id).then((server) => [server?.done, server?.version]))
    .toEqual([false, 3]);
});

test("lock/unlock: persisted; a locked row refuses toggle and delete", async ({
  page,
  rows,
  gate,
  ready,
}) => {
  const task = await rows.create("lock");
  const lock = page.getByTestId(`lock-${task.id}`);
  await ready(`/?q=${encodeURIComponent(rows.tag)}`);
  gate.close();

  await lock.click();
  await gate.hold("SetTaskLocked", () => expect(lock).toBeDisabled());
  await gate.hold("ListTasks");
  await expect(lock).toHaveAttribute("aria-pressed", "true");
  await expect(toggle(page, task.id), "a locked row's checkbox is disabled").toBeDisabled();
  await expect(
    page.getByTestId(`delete-${task.id}`),
    "a locked row cannot be deleted",
  ).toBeDisabled();
  await expect.poll(() => rows.read(task.id).then((server) => server?.locked)).toBe(true);

  await lock.click();
  await gate.hold("SetTaskLocked");
  await gate.hold("ListTasks");
  await expect(lock).toHaveAttribute("aria-pressed", "false");
  await expect(toggle(page, task.id), "unlocking re-enables the row").toBeEnabled();
  await expect.poll(() => rows.read(task.id).then((server) => server?.locked)).toBe(false);
});

test("a stale toggle is refused, explained, and the page reloads", async ({
  page,
  rows,
  gate,
  ready,
}) => {
  const task = await rows.create("stale toggle");
  await ready(`/?q=${encodeURIComponent(rows.tag)}`);
  await rows.changeElsewhere(task.id);
  gate.close();

  await toggle(page, task.id).click();
  await gate.hold("ToggleTask");
  await expect(page.getByTestId("error"), "the conflict is explained").toContainText(/changed/i);
  await gate.hold("ListTasks");
  await expect(toggle(page, task.id)).not.toBeChecked();
  await expect(toggle(page, task.id), "the reloaded row is writable").toBeEnabled();
  await expect.poll(() => rows.read(task.id).then((server) => server?.done)).toBe(false);
});

test("a stale delete is refused and the row stays", async ({ page, rows, gate, ready }) => {
  const task = await rows.create("stale delete");
  await ready(`/?q=${encodeURIComponent(rows.tag)}`);
  await rows.changeElsewhere(task.id);
  gate.close();

  await remove(page, task.id);
  await gate.hold("DeleteTask", () => expect(row(page, task.id)).toHaveCount(1));
  await gate.hold("ListTasks");
  await expect(row(page, task.id), "the reloaded page agrees").toHaveCount(1);
  await expect(page.getByTestId("error")).toContainText(/changed/i);
});

test("delete: the row leaves with the reload", async ({ page, rows, gate, ready }) => {
  const task = await rows.create("delete");
  await ready(`/?q=${encodeURIComponent(rows.tag)}`);
  gate.close();

  await remove(page, task.id);
  await gate.hold("DeleteTask", () => expect(row(page, task.id)).toHaveCount(1));
  await gate.hold("ListTasks");
  await expect(row(page, task.id)).toHaveCount(0);
  await expect.poll(() => rows.read(task.id)).toBeUndefined();
});
