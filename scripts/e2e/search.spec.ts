import { expect, test } from "./fixtures.ts";
import { rpc } from "./env.ts";

test.beforeEach(async ({ rows }) => {
  for (const name of ["alpha", "beta", "gamma"]) await rows.create(name);
});

test("search: the URL drives the server filter (Pacer debounce)", async ({ page, rows, ready }) => {
  const titles = page.getByTestId("task-title");
  await ready(`/?q=${encodeURIComponent(rows.tag)}`);
  await expect(titles).toHaveCount(3);

  await page.getByTestId("search").fill(`${rows.tag} beta`);
  await expect(page).toHaveURL((url) => url.searchParams.get("q") === `${rows.tag} beta`);
  await expect(titles).toHaveText([`${rows.tag} beta`]);

  await page.getByTestId("search").fill(rows.tag);
  await expect(page).toHaveURL((url) => url.searchParams.get("q") === rows.tag);
  await expect(titles).toHaveCount(3);

  // Clearing the search drops `q` and shows unfiltered rows again.
  const seedTitle = (await rpc((client) => client.ListTasks({}))).tasks[0]!.title;
  await page.getByTestId("search").fill("");
  await expect(page).toHaveURL((url) => !url.searchParams.has("q"));
  await expect(titles.filter({ hasText: seedTitle })).toHaveCount(1);
});

test("pagination: page 2 with pageSize=1", async ({ page, rows, ready }) => {
  await ready(`/?q=${encodeURIComponent(rows.tag)}&pageSize=1&page=2`);
  await expect(page.getByTestId("page-info")).toContainText("Page 2 of 3");
  await expect(page.getByTestId("task-title")).toHaveText([`${rows.tag} beta`]);
});

test("pagination: an out-of-range page is clamped to the last page", async ({
  page,
  rows,
  ready,
}) => {
  await ready(`/?q=${encodeURIComponent(rows.tag)}&pageSize=1&page=99`);
  await expect(page).toHaveURL((url) => url.searchParams.get("page") === "3");
  await expect(page.getByTestId("page-info")).toContainText("Page 3 of 3");
  await expect(page.getByTestId("task-title")).toHaveText([`${rows.tag} gamma`]);
});
