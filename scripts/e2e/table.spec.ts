import { expect, test } from "./fixtures.ts";

test("table: TanStack Table + Virtual rows carry the list's actions", async ({
  page,
  rows,
  ready,
}) => {
  const open = await rows.create("open");
  const locked = await rows.create("locked", { locked: true });
  await ready(`/table?q=${encodeURIComponent(rows.tag)}&pageSize=50`);
  await expect(page.getByTestId("task-table")).toBeVisible();
  await expect(page.locator('[data-testid^="table-task-"]')).toHaveCount(2);

  const tableRow = (id: string) => page.getByTestId(`table-task-${id}`);
  const toggle = tableRow(open.id).getByTestId(`toggle-${open.id}`);
  const done = () => rows.read(open.id).then((server) => server?.done);

  // A row ignores clicks while its write is in flight (the next CAS needs the
  // confirmed version), so each click waits for the refetch its write triggers.
  const refetched = () =>
    page.waitForResponse(
      (response) =>
        /\/api\/rpc\/?$/.test(response.url()) &&
        (response.request().postData() ?? "").includes('"ListTasks"'),
    );
  for (const expected of [true, false]) {
    const settled = refetched();
    await toggle.click();
    await settled;
    await expect(toggle).toBeChecked({ checked: expected });
    await expect.poll(done, "the table toggle is persisted").toBe(expected);
  }

  await expect(
    tableRow(open.id).getByTestId(`delete-${open.id}`),
    "table rows offer delete",
  ).toBeEnabled();
  await expect(
    tableRow(locked.id).getByTestId(`delete-${locked.id}`),
    "a locked table row cannot be deleted",
  ).toBeDisabled();
});
