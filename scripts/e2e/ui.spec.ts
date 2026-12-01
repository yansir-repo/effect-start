import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";

const criticalViolations = async (page: Page) => {
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
  return result.violations.filter((violation) => violation.impact === "critical");
};

test("a11y: no critical WCAG 2 A/AA violations", async ({ page, rows, ready }) => {
  await rows.create("a11y");
  await ready("/");
  expect(await criticalViolations(page)).toEqual([]);
});

test("theme: dark is stored, restored before paint on reload, and stays accessible", async ({
  page,
  ready,
}) => {
  const theme = () => page.evaluate(() => document.documentElement.dataset.theme);
  const background = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  await ready("/");
  const light = await background();

  await page.getByTestId("theme-dark").click();
  await expect.poll(theme).toBe("dark");
  await page.reload({ waitUntil: "domcontentloaded" });
  expect(await theme(), "the stored theme is applied on load").toBe("dark");
  await expect(page.getByRole("radio", { name: "Dark" }), "the chosen segment").toBeChecked();
  await expect(page.locator("html[data-hydrated]")).toHaveCount(1);
  expect(await theme(), "the root's post-hydration render keeps the stored theme").toBe("dark");
  expect(await background(), "dark changes the background token").not.toBe(light);
  expect(await criticalViolations(page), "dark mode").toEqual([]);
});

test.describe("narrow viewport", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("390px: no horizontal overflow", async ({ page, ready }) => {
    await ready("/");
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
    ).toBe(true);
  });
});

test("multi-tab: a write in one tab refreshes the other (BroadcastChannel)", async ({
  page,
  context,
  rows,
  ready,
  titled,
}) => {
  await rows.create("anchor");
  const path = `/?q=${encodeURIComponent(rows.tag)}`;
  const other = await context.newPage();
  await other.goto(path);
  await expect(other.getByTestId("create-submit")).toBeEnabled();
  await ready(path);

  const title = `${rows.tag} synced`;
  await page.getByTestId("title").fill(title);
  await page.getByTestId("create-submit").click();
  await expect(titled(title)).toHaveCount(1);
  await expect(other.getByTestId("task-title").filter({ hasText: title })).toHaveCount(1);
});
