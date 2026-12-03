import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";

/**
 * The assistant (docs/adr/0013-think-chat-agent.md): what it writes goes
 * through the RPC for the signed-in user, and the board shows the server's row
 * once the turn ends, here and in another tab. The target's model answers
 * (Workers AI, `vp dev` included), so every assertion is the server's state
 * (the board, the row's version), never the reply's wording.
 *
 * Every test shares the E2E user's one conversation (tests run in parallel, in
 * both engines), so each asserts only on its own tag: the board reads `?q=<tag>`.
 *
 * Turns take one at a time, across workers and engines (`oneTurnAtATime`).
 * Failure model: agents 0.34 stores a message sent while another turn runs
 * at once, so that turn's prompt ends with someone else's message and the
 * model may answer that one instead of its own. Removal
 * condition: agents 0.35, which stores it when its own turn starts
 * (transcript U1, A1, U2, A2; cloudflare/agents PR 2929): delete the lock.
 */
const LOCK = path.join(os.tmpdir(), "effect-start-e2e-chat-turn");
const STALE_MS = 60_000;

// A test waits for the turns queued before its own (up to the lock's poll),
// then takes its turn (up to `STALE_MS`): a shorter test timeout would end the
// test, and release the lock, while its turn still runs.
test.describe.configure({ timeout: 4 * STALE_MS });

const claimLock = (): boolean => {
  try {
    fs.mkdirSync(LOCK);
    return true;
  } catch {
    // A holder that died long ago (a killed run) does not hold the turn.
    const age = Date.now() - (fs.statSync(LOCK, { throwIfNoEntry: false })?.mtimeMs ?? Date.now());
    if (age > STALE_MS) fs.rmSync(LOCK, { recursive: true, force: true });
    return false;
  }
};

const oneTurnAtATime = async (turn: () => Promise<void>) => {
  await expect.poll(claimLock, { timeout: 2 * STALE_MS, message: "the chat turn lock" }).toBe(true);
  try {
    await turn();
  } finally {
    fs.rmSync(LOCK, { recursive: true, force: true });
  }
};

/**
 * Send one message and hold the turn until `done` holds: the board's state the
 * turn was asked for, which appears only once the turn ended and the board reloaded.
 */
const ask = (page: Page, text: string, done: () => Promise<void>) =>
  oneTurnAtATime(async () => {
    const input = page.getByTestId("chat-input");
    await expect(input).toBeVisible();
    await input.fill(text);
    await page.getByTestId("chat-send").click();
    await done();
  });

test("the assistant creates a task; the board beside it shows the server's row", async ({
  page,
  rows,
  ready,
  titled,
}) => {
  await rows.create("anchor");
  await ready(`/chat?q=${encodeURIComponent(rows.tag)}`);
  await expect(page.getByTestId("task-count")).toHaveText("1");

  const title = `${rows.tag} via assistant`;
  await ask(page, `Create a task titled "${title}".`, () =>
    expect(titled(title), "the turn's end reloads the board").toHaveCount(1, { timeout: 60_000 }),
  );
  await expect(page.getByTestId("task-count")).toHaveText("2");
});

test("the assistant completes a task with the version it read", async ({ page, rows, ready }) => {
  const task = await rows.create("finish me");
  await ready(`/chat?q=${encodeURIComponent(rows.tag)}`);
  await expect(page.getByTestId(`toggle-${task.id}`)).not.toBeChecked();

  await ask(page, `Mark the task "${task.title}" as done.`, () =>
    expect(page.getByTestId(`toggle-${task.id}`)).toBeChecked({ timeout: 60_000 }),
  );
  expect((await rows.read(task.id))?.version, "one write, with the version it listed").toBe(
    task.version + 1,
  );
});

test("another tab's board follows the assistant's write", async ({
  page,
  context,
  rows,
  ready,
}) => {
  await rows.create("anchor");
  const board = await context.newPage();
  await board.goto(`/?q=${encodeURIComponent(rows.tag)}`);
  await expect(board.getByTestId("task-count")).toHaveText("1");

  await ready(`/chat?q=${encodeURIComponent(rows.tag)}`);
  const title = `${rows.tag} from the other tab`;
  await ask(page, `Create a task titled "${title}".`, () =>
    expect(
      board.getByTestId("task-title").filter({ hasText: title }),
      "the other tab reloads on the channel",
    ).toHaveCount(1, { timeout: 60_000 }),
  );
});
