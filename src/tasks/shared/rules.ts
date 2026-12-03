import type { TaskFilter, TaskQuery } from "./tasks.ts";

/**
 * The task domain's rules as plain data and plain functions: the part of the
 * domain the browser runs. The browser never loads Effect
 * (docs/adr/0011-effect-stays-on-the-server.md), so it cannot run the schemas
 * in `tasks.ts`; those schemas are built from the constants here, and
 * `rules.test.ts` proves every function below decides exactly what its schema
 * decides, on arbitrary input. Change a rule here and that test decides.
 */

export const PRIORITIES = ["low", "medium", "high"] as const;
export type Priority = (typeof PRIORITIES)[number];

export const TASK_STATUSES = ["open", "done"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

/** The longest title and search text, measured before trimming (what was typed). */
export const TEXT_MAX_LENGTH = 120;

/** A title must contain a non-space character: exactly "non-empty after trim". */
export const NON_BLANK = /\S/;
export const TITLE_REQUIRED = "Enter a title";

/**
 * A new task's fields the user left unsaid: the create form's initial values
 * and what the assistant fills in (`src/app/server/chat-agent.ts`).
 */
export const NEW_TASK_DEFAULTS: { readonly dueInDays: number; readonly priority: Priority } = {
  dueInDays: 7,
  priority: "medium",
};

export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 100;

/**
 * The title input's HTML constraints: the browser's own validation of the
 * `Title` schema (`required` + `pattern` is NON_BLANK on the whole value,
 * `maxlength` is TEXT_MAX_LENGTH). No script validates the form.
 */
export const TITLE_CONSTRAINTS = {
  required: true,
  maxLength: TEXT_MAX_LENGTH,
  pattern: "[\\s\\S]*\\S[\\s\\S]*",
} as const;

/** The search box text as the filter carries it (trimmed), or `undefined` if it is too long. */
export const searchText = (text: string): string | undefined =>
  text.length <= TEXT_MAX_LENGTH ? text.trim() : undefined;

const isOneOf = <A extends string>(values: ReadonlyArray<A>, value: unknown): value is A =>
  typeof value === "string" && (values as ReadonlyArray<string>).includes(value);

const isWhole = (value: unknown, min: number, max: number): value is number =>
  Number.isSafeInteger(value) && (value as number) >= min && (value as number) <= max;

/**
 * A URL's search as a `TaskFilter`, or `undefined` when it is not one: the
 * `TaskFilter` decode. Every field is optional; unknown fields are dropped.
 */
export const parseFilter = (raw: unknown): TaskFilter | undefined => {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return undefined;
  const { status, q, page, pageSize } = raw as Record<string, unknown>;
  if (status !== undefined && !isOneOf(TASK_STATUSES, status)) return undefined;
  if (page !== undefined && !isWhole(page, 1, Number.MAX_SAFE_INTEGER)) return undefined;
  if (pageSize !== undefined && !isWhole(pageSize, 1, MAX_PAGE_SIZE)) return undefined;
  const text = q === undefined ? undefined : typeof q === "string" ? searchText(q) : null;
  if (text === null || (q !== undefined && text === undefined)) return undefined;
  return {
    ...(status === undefined ? {} : { status }),
    ...(text === undefined ? {} : { q: text }),
    ...(page === undefined ? {} : { page }),
    ...(pageSize === undefined ? {} : { pageSize }),
  };
};

/** A filter with its defaults applied, once. */
export const resolveQuery = (filter: TaskFilter): TaskQuery => ({
  status: filter.status,
  q: filter.q ?? "",
  page: filter.page ?? 1,
  pageSize: filter.pageSize ?? DEFAULT_PAGE_SIZE,
});
