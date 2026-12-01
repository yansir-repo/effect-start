import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";

/**
 * Optimistic writes, each on its own row, at `/?q=<tag>` so the page holds only
 * this test's rows. The RPC gate holds every response: the optimistic state is
 * asserted while a write is held, the outcome after it is released, and the
 * refetch the write triggers is held and released the same way.
 */
const row = (page: Page, id: string) => page.getByTestId(`task-${id}`);
const toggle = (page: Page, id: string) => page.getByTestId(`toggle-${id}`);
const remove = async (page: Page, id: string) => {
  await page.getByTestId(`delete-${id}`).click();
  await page.getByTestId(`confirm-delete-${id}`).click();
};

test("create: provisional row, cleared form and total while held; the server row replaces it", async ({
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
    await expect(titled(title)).toHaveCount(1);
    await expect(page.getByTestId("title"), "the form clears with it").toHaveValue("");
    await expect(page.getByTestId("task-count"), "the total increments with it").toHaveText("2");
    await expect(page.locator('[data-testid^="task-tmp:"]'), "it is provisional").toHaveCount(1);
  });
  await gate.hold("ListTasks", async () => {
    await expect(
      page.locator("[data-switching]"),
      "refetching the same page after a write must not dim the list",
    ).toHaveCount(0);
  });
  await expect(page.locator('[data-testid^="task-tmp:"]')).toHaveCount(0);
  await expect(titled(title)).toHaveCount(1);
});

test("toggle: checked at once, kept by the refetch", async ({ page, rows, gate, ready }) => {
  const task = await rows.create("toggle");
  await ready(`/?q=${encodeURIComponent(rows.tag)}`);
  gate.close();

  await toggle(page, task.id).click();
  await gate.hold("ToggleTask", () => expect(toggle(page, task.id)).toBeChecked());
  await gate.hold("ListTasks");
  await expect(toggle(page, task.id)).toBeChecked();
  await expect.poll(() => rows.read(task.id).then((server) => server?.done)).toBe(true);
});

test("a row is writable again when its write returns, before the refetch", async ({
  page,
  rows,
  gate,
  ready,
}) => {
  const task = await rows.create("rewrite");
  await ready(`/?q=${encodeURIComponent(rows.tag)}`);
  gate.close();

  await toggle(page, task.id).click();
  await gate.hold("ToggleTask");
  // The write's response carries version 2; the page still says version 1.
  await gate.hold("ListTasks", async () => {
    await toggle(page, task.id).click();
    await gate.hold("ToggleTask", () => expect(toggle(page, task.id)).not.toBeChecked());
  });
  gate.open();
  await expect(toggle(page, task.id)).not.toBeChecked();
  await expect(page.getByTestId("error"), "the second write was not a conflict").toHaveCount(0);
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
  await gate.hold("SetTaskLocked", () => expect(lock).toHaveAttribute("aria-pressed", "true"));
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

test("toggle rollback: a stale version is refused and the checkbox returns", async ({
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
  await gate.hold("ToggleTask", () => expect(toggle(page, task.id)).toBeChecked());
  // The refusal alone rolls it back, before the refetch is delivered.
  await expect(toggle(page, task.id)).not.toBeChecked();
  await expect(page.getByTestId("error"), "the conflict is explained").toContainText(/changed/i);
  await gate.hold("ListTasks");
  await expect(toggle(page, task.id)).not.toBeChecked();
});

test("delete rollback: a stale delete is refused and the row returns", async ({
  page,
  rows,
  gate,
  ready,
}) => {
  const task = await rows.create("stale delete");
  await ready(`/?q=${encodeURIComponent(rows.tag)}`);
  await rows.changeElsewhere(task.id);
  gate.close();

  await remove(page, task.id);
  await gate.hold("DeleteTask", () => expect(row(page, task.id)).toHaveCount(0));
  await expect(row(page, task.id), "a refused delete rolls back").toHaveCount(1);
  await gate.hold("ListTasks");
  await expect(row(page, task.id), "the refetched page agrees").toHaveCount(1);
});

test("delete: removed at once, confirmed by the refetch", async ({ page, rows, gate, ready }) => {
  const task = await rows.create("delete");
  await ready(`/?q=${encodeURIComponent(rows.tag)}`);
  gate.close();

  await remove(page, task.id);
  await gate.hold("DeleteTask", () => expect(row(page, task.id)).toHaveCount(0));
  await gate.hold("ListTasks");
  await expect(row(page, task.id)).toHaveCount(0);
  await expect.poll(() => rows.read(task.id)).toBeUndefined();
});
