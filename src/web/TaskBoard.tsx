import { useAtomRefresh, useAtomSet, useAtomValue } from "@effect/atom-react";
import { effectTsResolver } from "@hookform/resolvers/effect-ts";
import { useNavigate } from "@tanstack/react-router";
import { DateTime, Exit, Option } from "effect";
import { AsyncResult } from "effect/reactivity";
import { useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { matchesQuery } from "../shared/query.ts";
import {
  CreateTaskInput,
  resolveQuery,
  type Priority,
  type Task,
  type TaskFilter,
} from "../shared/tasks.ts";
import {
  createTask,
  deleteTask,
  optimisticPage,
  pageAtom,
  sameQuery,
  setTaskLocked,
  toggleTask,
} from "./api.ts";
import { failureMessage, isStale } from "./errors.ts";
import { formatDue, priorityLabel } from "./format.ts";
import { TaskPager, TaskToolbar } from "./TaskFilters.tsx";
import { TaskTable } from "./TaskTable.tsx";
import { notifyTasksChanged, subscribeTasksChanged } from "./tasks-channel.ts";

export type BoardView = "list" | "table";

type FormValues = typeof CreateTaskInput.Encoded;
type SubmitValues = typeof CreateTaskInput.Type;

/**
 * Every write goes through one tracker: starting a write clears the previous
 * error, finishing it reports (message, stale-page refetch, other tabs). It
 * hands the exit back so the caller can react to its own outcome.
 */
type Track = <A>(write: () => Promise<Exit.Exit<A, unknown>>) => Promise<Exit.Exit<A, unknown>>;

export function TaskBoard({
  filter,
  to,
  view,
}: {
  readonly filter: TaskFilter;
  readonly to: "/" | "/table";
  readonly view: BoardView;
}) {
  const shown = useAtomValue(optimisticPage);
  const source = useAtomValue(pageAtom);
  const refresh = useAtomRefresh(pageAtom);
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const loaded = Option.getOrUndefined(AsyncResult.value(shown));
  const page = loaded?.page;
  const loadError = AsyncResult.isFailure(shown)
    ? failureMessage(shown.cause, "Could not load tasks.")
    : undefined;

  const track: Track = (write) => {
    setError(null);
    return write().then((exit) => {
      if (Exit.isSuccess(exit)) {
        notifyTasksChanged();
      } else {
        setError(failureMessage(exit.cause) ?? null);
        if (isStale(exit.cause)) refresh();
      }
      return exit;
    });
  };

  useEffect(() => subscribeTasksChanged(refresh), [refresh]);

  // Clamp against the server's page, never the optimistic one: deleting the
  // last row of the last page leaves `?page=N` past the end.
  useEffect(() => {
    if (!AsyncResult.isSuccess(source) || source.waiting) return;
    const served = source.value.page;
    const last = Math.max(1, Math.ceil(served.total / served.pageSize));
    if (served.page > last) {
      void navigate({ to, search: { ...filter, page: last }, replace: true });
    }
  }, [source, filter, navigate, to]);

  // Dim only when the rows on screen answer a different URL than the current
  // one (a new filter/page is loading). Refetching the same page after a write
  // is not news: the write is already on screen.
  const switching = loaded !== undefined && !sameQuery(loaded.filter, filter);
  const refreshing = source.waiting;
  const query = resolveQuery(filter);
  const filtered = query.q !== "" || query.status !== undefined;

  return (
    <main className="page">
      <header className="page-head">
        <h1>
          Tasks
          <span className="count" data-testid="task-count" aria-live="polite">
            {page?.total ?? 0}
          </span>
        </h1>
        <p className="lede">
          Rendered on the server from D1, cached in an Effect Atom, written through Effect RPC.
        </p>
      </header>

      <CreateTaskForm filter={filter} track={track} onNotice={setNotice} />

      {notice !== null && (
        <p className="banner info" data-testid="notice" role="status">
          {notice}
          <button type="button" className="banner-close" aria-label="Dismiss" onClick={() => setNotice(null)}>
            ×
          </button>
        </p>
      )}
      {error !== null && (
        <p className="banner danger" data-testid="error" role="alert">
          {error}
          <button type="button" className="banner-close" aria-label="Dismiss" onClick={() => setError(null)}>
            ×
          </button>
        </p>
      )}

      <section className="sheet" aria-busy={switching} data-switching={switching || undefined}>
        <TaskToolbar filter={filter} to={to} refreshing={refreshing} onRefresh={refresh} />

        {loadError !== undefined && (
          <div className="state" data-testid="load-error" role="alert">
            <p>{loadError}</p>
            <button type="button" className="button" onClick={refresh}>
              Try again
            </button>
          </div>
        )}
        {page === undefined && loadError === undefined && (
          <div className="state" data-testid="loading" aria-live="polite">
            <span className="spinner" aria-hidden="true" /> Loading tasks…
          </div>
        )}
        {page !== undefined && page.tasks.length === 0 && (
          <div className="state" data-testid="empty" role="status">
            <p className="state-title">{filtered ? "Nothing matches" : "No tasks yet"}</p>
            <p>{filtered ? "Try another search or status." : "Add your first one above."}</p>
          </div>
        )}

        {page !== undefined && page.tasks.length > 0 &&
          (view === "table" ? (
            <TaskTable tasks={page.tasks} total={page.total} page={page.page} pageSize={page.pageSize} />
          ) : (
            <ul className="tasks" data-testid="tasks" ref={listRef} tabIndex={-1} aria-label="Tasks">
              {page.tasks.map((task) => (
                <TaskRow
                  key={task.id}
                  task={task}
                  track={track}
                  onDeleted={() => listRef.current?.focus()}
                />
              ))}
            </ul>
          ))}

        {page !== undefined && <TaskPager page={page} filter={filter} to={to} />}
      </section>
    </main>
  );
}

function TaskRow({
  task,
  track,
  onDeleted,
}: {
  readonly task: Task;
  readonly track: Track;
  readonly onDeleted: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const toggle = useAtomSet(toggleTask(task.id), { mode: "promiseExit" });
  const remove = useAtomSet(deleteTask(task.id), { mode: "promiseExit" });
  const lock = useAtomSet(setTaskLocked(task.id), { mode: "promiseExit" });
  // One write per row at a time: the next CAS needs the version this one makes.
  const toggling = useAtomValue(toggleTask(task.id)).waiting;
  const deleting = useAtomValue(deleteTask(task.id)).waiting;
  const locking = useAtomValue(setTaskLocked(task.id)).waiting;
  const writing = toggling || deleting || locking;
  const provisional = task.id.startsWith("tmp:");
  const disabled = provisional || writing;
  // A locked task refuses toggle and delete on the server; the UI says so first.
  const frozen = disabled || task.locked;

  const onDelete = () =>
    track(() => remove(task.version)).then((exit) => {
      setConfirming(false);
      if (Exit.isSuccess(exit)) onDeleted();
    });

  return (
    <li
      className="task"
      data-done={task.done || undefined}
      data-locked={task.locked || undefined}
      data-provisional={provisional || undefined}
      data-testid={`task-${task.id}`}
    >
      <input
        type="checkbox"
        className="check"
        checked={task.done}
        aria-label={`Toggle ${task.title}`}
        data-testid={`toggle-${task.id}`}
        disabled={frozen}
        title={task.locked ? "Unlock to change" : undefined}
        onChange={() => void track(() => toggle(task.version))}
      />
      <div className="task-body">
        <span className="task-title" data-testid="task-title">
          {task.title}
        </span>
        <span className="task-meta">
          <span className={`priority priority-${task.priority}`}>{priorityLabel[task.priority]}</span>
          <span>Due {formatDue(task.due)}</span>
          {task.locked && <span className="tag">Locked</span>}
          {provisional && <span className="tag saving">Saving…</span>}
        </span>
      </div>
      <div className="task-actions">
        {confirming ? (
          <>
            <button
              type="button"
              className="button danger small"
              aria-label={`Confirm delete ${task.title}`}
              data-testid={`confirm-delete-${task.id}`}
              disabled={frozen}
              onClick={() => void onDelete()}
            >
              Delete
            </button>
            <button
              type="button"
              className="button ghost small"
              data-testid={`cancel-delete-${task.id}`}
              onClick={() => setConfirming(false)}
            >
              Keep
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              className="icon-button"
              aria-label={`${task.locked ? "Unlock" : "Lock"} ${task.title}`}
              aria-pressed={task.locked}
              title={task.locked ? "Unlock" : "Lock"}
              data-testid={`lock-${task.id}`}
              data-active={task.locked || undefined}
              disabled={disabled}
              onClick={() =>
                void track(() => lock({ expectedVersion: task.version, locked: !task.locked }))
              }
            >
              <LockIcon locked={task.locked} />
            </button>
            <button
              type="button"
              className="icon-button"
              aria-label={`Delete ${task.title}`}
              title={task.locked ? "Unlock to delete" : "Delete"}
              data-testid={`delete-${task.id}`}
              disabled={frozen}
              onClick={() => setConfirming(true)}
            >
              <TrashIcon />
            </button>
          </>
        )}
      </div>
    </li>
  );
}

/** A week out, as the `<input type="date">` value. */
const defaultDue = (): string => DateTime.formatIsoDate(DateTime.add(DateTime.nowUnsafe(), { days: 7 }));

function CreateTaskForm({
  filter,
  track,
  onNotice,
}: {
  readonly filter: TaskFilter;
  readonly track: Track;
  readonly onNotice: (message: string | null) => void;
}) {
  const create = useAtomSet(createTask, { mode: "promiseExit" });
  const [defaults] = useState<FormValues>(() => ({ title: "", due: defaultDue(), priority: "medium" }));
  const inFlight = useRef(false);
  const form = useForm<FormValues, unknown, SubmitValues>({
    resolver: effectTsResolver(CreateTaskInput, undefined, { mode: "async" }),
    defaultValues: defaults,
    mode: "onSubmit",
  });

  const onSubmit = form.handleSubmit((input) => {
    // A ref is synchronous; `isSubmitting` alone can lose a fast double click.
    if (inFlight.current) return;
    inFlight.current = true;
    const typed = form.getValues();
    onNotice(null);
    // Clear the form with the optimistic row, not after the reload.
    form.reset({ ...defaults, due: typed.due, priority: typed.priority });
    return track(() => create({ input, commandId: crypto.randomUUID(), filter }))
      .then((exit) => {
        if (Exit.isFailure(exit)) {
          // The provisional row rolled back; give the typed values back.
          form.reset(typed);
        } else if (!matchesQuery(exit.value, resolveQuery(filter))) {
          onNotice("Task created — it is hidden by the current filter.");
        }
      })
      .finally(() => {
        inFlight.current = false;
      });
  });

  const errors = form.formState.errors;
  const fieldError = (name: keyof FormValues) =>
    errors[name]?.message !== undefined ? (
      <small className="field-error" id={`${name}-error`} data-testid={`${name}-error`} role="alert">
        {errors[name].message}
      </small>
    ) : null;
  const invalid = (name: keyof FormValues) => ({
    "aria-invalid": errors[name] ? true : undefined,
    "aria-describedby": errors[name] ? `${name}-error` : undefined,
  });

  return (
    <form
      className="composer"
      data-testid="create-form"
      aria-label="New task"
      aria-busy={form.formState.isSubmitting}
      onSubmit={(event) => void onSubmit(event)}
    >
      <label className="field field-title">
        <span className="field-label">Title</span>
        <input
          {...form.register("title")}
          {...invalid("title")}
          data-testid="title"
          placeholder="What needs doing?"
          autoComplete="off"
        />
        {fieldError("title")}
      </label>
      <label className="field">
        <span className="field-label">Due</span>
        <input {...form.register("due")} {...invalid("due")} data-testid="due" type="date" />
        {fieldError("due")}
      </label>
      <label className="field">
        <span className="field-label">Priority</span>
        <select {...form.register("priority")} {...invalid("priority")} data-testid="priority">
          {(Object.keys(priorityLabel) as ReadonlyArray<Priority>).map((key) => (
            <option key={key} value={key}>
              {priorityLabel[key]}
            </option>
          ))}
        </select>
        {fieldError("priority")}
      </label>
      <button
        type="submit"
        className="button primary"
        data-testid="create-submit"
        disabled={form.formState.isSubmitting}
      >
        {form.formState.isSubmitting ? "Adding…" : "Add task"}
      </button>
    </form>
  );
}

function LockIcon({ locked }: { readonly locked: boolean }) {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
      <rect x="3.25" y="7" width="9.5" height="6.5" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.3" />
      <path
        d={locked ? "M5.5 7V5a2.5 2.5 0 0 1 5 0v2" : "M5.5 7V5a2.5 2.5 0 0 1 4.9-.7"}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
      />
    </svg>
  );
}

function TrashIcon() {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
      <path
        d="M6 2.75h4M2.75 4.5h10.5M4.25 4.5l.6 8.1a1 1 0 0 0 1 .9h4.3a1 1 0 0 0 1-.9l.6-8.1"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
