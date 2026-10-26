import { expect, test } from "./fixtures.ts";
import { rpc } from "./env.ts";

test.beforeEach(async ({ rows }) => {
  for (const name of ["alpha", "beta", "gamma"]) await rows.create(name);
});

test("search: the URL drives the server filter (debounced commit)", async ({
  page,
  rows,
  ready,
}) => {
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

/**
 * Back after two searches stays on the first one: the URL is the filter
 * state, so the text box follows it and never navigates it back.
 */
test("search history: Back/Forward own the text box", async ({ page, rows, ready }) => {
  const search = page.getByTestId("search");
  const titles = page.getByTestId("task-title");
  const first = `${rows.tag} alpha`;
  const second = `${rows.tag} beta`;
  const at = (q: string | null) => (url: URL) => url.searchParams.get("q") === q;
  await ready("/");

  await search.fill(first);
  await expect(page).toHaveURL(at(first));
  await search.fill(second);
  await expect(page).toHaveURL(at(second));

  await page.goBack();
  await expect(page).toHaveURL(at(first));
  await expect(search).toHaveValue(first);
  // Back is settled once its page renders; the URL must still hold after that
  // (a value-reconciling debounce would navigate forward again).
  await expect(titles).toHaveText([first]);
  await expect(page).toHaveURL(at(first));

  await page.goForward();
  await expect(page).toHaveURL(at(second));
  await expect(search).toHaveValue(second);

  await page.goBack();
  await page.goBack();
  await expect(page).toHaveURL(at(null));
  await expect(search).toHaveValue("");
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
