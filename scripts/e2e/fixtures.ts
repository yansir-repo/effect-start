import { randomUUID } from "node:crypto";
import { expect, test as base, type Page, type Route } from "@playwright/test";
import type { Task } from "../../src/tasks/shared/tasks.ts";
import { PREFIX, removeRows, rpc } from "./env.ts";

export { expect };

const RPC = /\/api\/rpc\/?$/;

type Held = { readonly tag: string; readonly release: () => void };

/**
 * The RPC gate. While closed, every RPC response is held until the test
 * releases it, so "the request is in flight" is a state the test controls:
 * optimistic UI is asserted while a write is held, rollback/confirmation after
 * it is released, and the refetch it triggers is held and released the same
 * way. Nothing depends on how fast the machine or the server is.
 */
export type Gate = {
  readonly close: () => void;
  readonly open: () => void;
  /** Resolves with the held request once one with this tag arrives. */
  readonly next: (tag: string) => Promise<Held>;
  /** Wait for a request with this tag, run `whileHeld`, then deliver its response. */
  readonly hold: (tag: string, whileHeld?: () => Promise<unknown>) => Promise<void>;
};

const installGate = async (page: Page): Promise<Gate> => {
  const held: Array<Held> = [];
  const waiters: Array<{ readonly tag: string; readonly resolve: (entry: Held) => void }> = [];
  let closed = false;
  const notify = () => {
    for (const waiter of [...waiters]) {
      const index = held.findIndex((entry) => entry.tag === waiter.tag);
      if (index !== -1) {
        waiters.splice(waiters.indexOf(waiter), 1);
        waiter.resolve(held.splice(index, 1)[0]!);
      }
    }
  };
  await page.route(RPC, async (route: Route) => {
    if (!closed) return route.continue();
    const tag = String(JSON.parse(route.request().postData() ?? "{}").tag);
    // Fetch with an encoding Playwright decodes: Cloudflare answers Firefox's
    // `zstd` in kind, and `route.fetch` hands zstd bytes back undecoded, so the
    // page would read garbage. The request and the server's answer are unchanged.
    const response = await route.fetch({
      headers: { ...route.request().headers(), "accept-encoding": "gzip, deflate" },
    });
    await new Promise<void>((release) => {
      held.push({ tag, release });
      notify();
    });
    await route.fulfill({ response });
  });
  const next = (tag: string) =>
    test.step(
      `RPC gate: ${tag} arrives`,
      () =>
        new Promise<Held>((resolve) => {
          waiters.push({ tag, resolve });
          notify();
        }),
      { timeout: 10_000 },
    );
  return {
    close: () => {
      closed = true;
    },
    open: () => {
      closed = false;
      for (const entry of held.splice(0)) entry.release();
    },
    next,
    hold: async (tag, whileHeld = async () => {}) => {
      const entry = await next(tag);
      await test.step(`RPC gate: while ${tag} is held`, whileHeld);
      entry.release();
    },
  };
};

/** Rows this test owns: every title carries the test's tag, and they are removed afterwards. */
export type Rows = {
  /** Unique per test; every owned title starts with it, so `?q=${tag}` shows only this test's rows. */
  readonly tag: string;
  readonly create: (name: string, options?: { readonly locked?: boolean }) => Promise<Task>;
  /** The row as the server has it now. */
  readonly read: (id: string) => Promise<Task | undefined>;
  /**
   * Another client changes the row (lock, then unlock: same content, version
   * +2), so the page's next write carries a stale version and the server
   * answers TaskConflict. That is the deterministic rollback path.
   */
  readonly changeElsewhere: (id: string) => Promise<void>;
};

type Fixtures = {
  readonly rows: Rows;
  readonly gate: Gate;
  /** The page with its document loaded and hydrated (the form's submit enables on hydration). */
  readonly ready: (path: string) => Promise<void>;
  readonly titled: (text: string) => ReturnType<Page["locator"]>;
  readonly noPageErrors: void;
  /**
   * Uncaught page errors a test provokes on purpose (`test.use`); every other
   * one still fails it. Empty by default.
   */
  readonly allowPageErrors: ReadonlyArray<RegExp>;
};

export const test = base.extend<Fixtures>({
  rows: async ({}, use) => {
    const tag = `${PREFIX}${randomUUID().slice(0, 8)}`;
    const read = async (id: string) => {
      const { tasks } = await rpc((client) => client.ListTasks({ q: tag, pageSize: 100 }));
      return tasks.find((task) => task.id === id);
    };
    const current = async (id: string) => {
      const row = await read(id);
      if (row === undefined) throw new Error(`row ${id} is gone`);
      return row;
    };
    await use({
      tag,
      read,
      create: async (name, { locked = false } = {}) => {
        const created = await rpc((client) =>
          client.CreateTask({
            input: {
              title: `${tag} ${name}`,
              due: new Date("2026-12-15T00:00:00.000Z"),
              priority: "medium",
            },
            commandId: randomUUID(),
          }),
        );
        return locked
          ? rpc((client) =>
              client.SetTaskLocked({
                id: created.id,
                expectedVersion: created.version,
                locked: true,
              }),
            )
          : created;
      },
      changeElsewhere: async (id) => {
        const row = await current(id);
        const locked = await rpc((client) =>
          client.SetTaskLocked({ id, expectedVersion: row.version, locked: true }),
        );
        await rpc((client) =>
          client.SetTaskLocked({ id, expectedVersion: locked.version, locked: false }),
        );
      },
    });
    await removeRows(tag);
  },

  gate: async ({ page }, use) => {
    const gate = await installGate(page);
    await use(gate);
    gate.open();
  },

  ready: async ({ page }, use) => {
    await use(async (path) => {
      await page.goto(path);
      await expect(page.getByTestId("create-submit")).toBeEnabled();
    });
  },

  titled: async ({ page }, use) => {
    await use((text) => page.getByTestId("task-title").filter({ hasText: text }));
  },

  // Every test fails on an uncaught error in any of its pages.
  allowPageErrors: [[], { option: true }],

  noPageErrors: [
    async ({ context, allowPageErrors }, use) => {
      const errors: Array<string> = [];
      context.on("weberror", (error) => errors.push(String(error.error())));
      await use();
      const unexpected = errors.filter(
        (error) => !allowPageErrors.some((allowed) => allowed.test(error)),
      );
      expect(unexpected, "uncaught page errors").toEqual([]);
    },
    { auto: true },
  ],
});
