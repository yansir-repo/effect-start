import {
  RegistryContext,
  useAtomInitialValues,
  useAtomSet,
  useAtomValue,
} from "@effect/atom-react";
import { effectTsResolver } from "@hookform/resolvers/effect-ts";
import { Exit } from "effect";
import { AsyncResult } from "effect/reactivity";
import { useContext, useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { useNavigate } from "@tanstack/react-router";
import {
  CreateTaskInput,
  type Priority,
  type Task,
  type TaskFilter,
  type TaskPage,
} from "../shared/tasks.ts";
import {
  createTaskOptimistic,
  deleteTaskOptimistic,
  loadTasks,
  optimisticTasks,
  tasksState,
  toggleTask,
  totalState,
} from "./api.ts";
import {
  errorTag,
  errorText,
  isUnauthorized,
  reloadForAuth,
} from "./errors.ts";
import { matchesTaskFilter } from "../shared/filter.ts";
import { notifyTasksChanged, subscribeTasksChanged } from "./tasks-channel.ts";
import { TaskFilters } from "./TaskFilters.tsx";
import { TaskTable } from "./TaskTable.tsx";
import { formatDue, priorityLabel } from "./format.ts";

type FormValues = typeof CreateTaskInput.Encoded;
type SubmitValues = typeof CreateTaskInput.Type;

const DEFAULTS: FormValues = {
  title: "",
  due: "2026-12-31",
  priority: "medium",
};

export function TaskBoard({
  initialPage,
  filter,
  to,
  view,
}: {
  readonly initialPage: TaskPage;
  readonly filter: TaskFilter;
  readonly to: "/" | "/table";
  readonly view: "list" | "table";
}) {
  useAtomInitialValues([
    [tasksState, AsyncResult.success(initialPage.tasks)],
    [totalState, initialPage.total],
  ]);
  const registry = useContext(RegistryContext);
  const result = useAtomValue(optimisticTasks);
  const total = useAtomValue(totalState);
  const load = useAtomSet(loadTasks, { mode: "promiseExit" });
  const setTotal = useAtomSet(totalState);
  const adjustTotal = (delta: number): void =>
    setTotal((value) => Math.max(0, value + delta));
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const listRef = useRef<HTMLUListElement>(null);
  const navigate = useNavigate();
  const tasks = AsyncResult.isSuccess(result) ? result.value : [];
  // A provisional row is only shown if it belongs on the current filtered page;
  // otherwise a create under `status=done` would flash and then disappear.
  const visibleTasks = tasks.filter(
    (task) => !task.id.startsWith("tmp:") || matchesTaskFilter(task, filter),
  );

  // A new URL/filter gives a new loader page; replace the cache with it.
  useEffect(() => {
    registry.set(tasksState, AsyncResult.success(initialPage.tasks));
    registry.set(totalState, initialPage.total);
  }, [registry, initialPage]);

  const page = filter.page ?? 1;
  const pageSize = filter.pageSize ?? 20;
  const pages = Math.max(1, Math.ceil(total / pageSize));

  // Deleting the last row of the last page leaves `?page=2` with total 1.
  useEffect(() => {
    if (page > pages) {
      void navigate({
        to,
        search: { ...filter, page: pages },
        replace: true,
      });
    }
  }, [filter, navigate, page, pages, to]);

  const reloadRef = useRef<() => Promise<void>>(() => Promise.resolve());
  const reload = (): Promise<void> => {
    setNotice(null);
    setRefreshing(true);
    return load(filter).then((exit) => {
      setRefreshing(false);
      if (Exit.isFailure(exit)) {
        if (isUnauthorized(exit.cause)) {
          reloadForAuth();
          return;
        }
        setError(errorText(exit.cause));
      } else {
        setError(null);
      }
    });
  };

  reloadRef.current = reload;
  useEffect(
    () =>
      subscribeTasksChanged(() => {
        void reloadRef.current();
      }),
    [],
  );

  return (
    <main className="page">
      <section className="intro">
        <h1>Tasks</h1>
        <p>
          The list is server-rendered from D1, seeded into an Effect Atom cache,
          and refreshed explicitly after each mutation.
        </p>
      </section>

      <TaskFilters filter={filter} total={total} to={to} />

      <CreateTaskForm
        filter={filter}
        onAdjustTotal={adjustTotal}
        onError={setError}
        onNotice={setNotice}
        onReload={reload}
      />

      {notice !== null && (
        <p className="notice" data-testid="notice" role="status">
          {notice}
        </p>
      )}

      {error !== null && (
        <p className="error" data-testid="error" role="alert">
          {error}
        </p>
      )}

      <section className="card">
        <div className="row between">
          <h2>
            Your tasks{" "}
            <span className="count" data-testid="task-count" aria-live="polite">
              {total}
            </span>
          </h2>
          <button
            type="button"
            className="ghost"
            data-testid="refresh"
            disabled={refreshing}
            aria-busy={refreshing}
            onClick={() => void reload()}
          >
            {refreshing ? "Refreshing…" : "Refresh"}
          </button>
        </div>

        {AsyncResult.isInitial(result) && (
          <p data-testid="loading" aria-live="polite">
            Loading…
          </p>
        )}
        {AsyncResult.isFailure(result) && (
          <p className="error" data-testid="load-error" role="alert">
            {errorText(result.cause, "Could not load tasks.")}
          </p>
        )}
        {AsyncResult.isSuccess(result) && tasks.length === 0 && (
          <p data-testid="empty" role="status">
            No tasks yet. Add one above.
          </p>
        )}

        {view === "table" ? (
          <TaskTable
            tasks={visibleTasks}
            total={total}
            page={page}
            pageSize={pageSize}
          />
        ) : (
          <ul
            className="tasks"
            data-testid="tasks"
            ref={listRef}
            tabIndex={-1}
            aria-label="Tasks"
          >
            {visibleTasks.map((task) => (
              <TaskRow
                key={task.id}
                task={task}
                onAdjustTotal={adjustTotal}
                onDeleted={() => listRef.current?.focus()}
                onError={setError}
                onReload={reload}
              />
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}

function TaskRow({
  task,
  onAdjustTotal,
  onError,
  onReload,
  onDeleted,
}: {
  readonly task: Task;
  readonly onAdjustTotal: (delta: number) => void;
  readonly onError: (message: string | null) => void;
  readonly onReload: () => Promise<void>;
  readonly onDeleted: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const toggle = useAtomSet(toggleTask, { mode: "promiseExit" });
  const remove = useAtomSet(deleteTaskOptimistic, { mode: "promiseExit" });
  const pending = task.id.startsWith("tmp:");

  const onToggle = (): Promise<void> => {
    onError(null);
    return toggle({
      payload: { id: task.id, expectedVersion: task.version },
    }).then((exit) => {
      if (Exit.isFailure(exit)) {
        if (isUnauthorized(exit.cause)) {
          reloadForAuth();
          return;
        }
        onError(errorText(exit.cause));
        const tag = errorTag(exit.cause);
        if (tag === "TaskConflict" || tag === "TaskNotFound") {
          return onReload().then(() => onError(errorText(exit.cause)));
        }
        return;
      }
      return onReload().then(() => {
        notifyTasksChanged();
      });
    });
  };

  const onDelete = (): Promise<void> => {
    onError(null);
    onAdjustTotal(-1);
    return remove({
      payload: { id: task.id, expectedVersion: task.version },
    }).then((exit) => {
      if (Exit.isFailure(exit)) {
        onAdjustTotal(1);
        setConfirming(false);
        if (isUnauthorized(exit.cause)) {
          reloadForAuth();
          return;
        }
        onError(errorText(exit.cause));
        const tag = errorTag(exit.cause);
        if (tag === "TaskConflict" || tag === "TaskNotFound") {
          return onReload().then(() => {
            onDeleted();
            onError(errorText(exit.cause));
          });
        }
        return;
      }
      return onReload().then(() => {
        notifyTasksChanged();
        onDeleted();
      });
    });
  };

  return (
    <li
      className={`task${task.done ? " done" : ""}${task.locked ? " locked" : ""}`}
      data-testid={`task-${task.id}`}
    >
      <input
        type="checkbox"
        checked={task.done}
        aria-label={`Toggle ${task.title}`}
        data-testid={`toggle-${task.id}`}
        disabled={pending}
        onChange={() => void onToggle()}
      />
      <div className="task-body">
        <span className="task-title" data-testid="task-title">
          {task.title}
        </span>
        <span className="meta">
          Due {formatDue(task.due)} · {priorityLabel[task.priority]}
          {task.locked ? " · locked" : ""}
          {pending ? " · saving…" : ""}
        </span>
      </div>
      {confirming ? (
        <span className="confirm-actions">
          <button
            type="button"
            className="ghost danger"
            aria-label={`Confirm delete ${task.title}`}
            data-testid={`confirm-delete-${task.id}`}
            disabled={pending}
            onClick={() => void onDelete()}
          >
            Confirm
          </button>
          <button
            type="button"
            className="ghost"
            data-testid={`cancel-delete-${task.id}`}
            disabled={pending}
            onClick={() => setConfirming(false)}
          >
            Cancel
          </button>
        </span>
      ) : (
        <button
          type="button"
          className="ghost danger"
          aria-label={`Delete ${task.title}`}
          data-testid={`delete-${task.id}`}
          disabled={pending}
          onClick={() => setConfirming(true)}
        >
          Delete
        </button>
      )}
    </li>
  );
}

function CreateTaskForm({
  filter,
  onAdjustTotal,
  onError,
  onNotice,
  onReload,
}: {
  readonly filter: TaskFilter;
  readonly onAdjustTotal: (delta: number) => void;
  readonly onError: (message: string | null) => void;
  readonly onNotice: (message: string | null) => void;
  readonly onReload: () => Promise<void>;
}) {
  const create = useAtomSet(createTaskOptimistic, { mode: "promiseExit" });
  const inFlight = useRef(false);
  const form = useForm<FormValues, unknown, SubmitValues>({
    resolver: effectTsResolver(CreateTaskInput, undefined, { mode: "async" }),
    defaultValues: DEFAULTS,
    mode: "onSubmit",
  });

  const onSubmit = form.handleSubmit((values) => {
    // A ref is synchronous; `isSubmitting` alone can lose a fast double click.
    if (inFlight.current) return;
    inFlight.current = true;
    // Clear the form with the optimistic row, not after the reload.
    const previous = form.getValues();
    onError(null);
    onNotice(null);
    const matches = matchesTaskFilter({ title: values.title, done: false }, filter);
    if (matches) onAdjustTotal(1);
    form.reset(DEFAULTS);
    return create({
      payload: { input: values, commandId: crypto.randomUUID() },
    })
      .then((exit) => {
        if (Exit.isFailure(exit)) {
          if (matches) onAdjustTotal(-1);
          if (isUnauthorized(exit.cause)) {
            reloadForAuth();
            return;
          }
          onError(errorText(exit.cause));
          // The optimistic row is rolled back; give the typed values back.
          form.reset(previous);
          return;
        }
        return onReload().then(() => {
          notifyTasksChanged();
          if (!matchesTaskFilter(exit.value, filter)) {
            onNotice("Task created, but it is hidden by the current filter.");
          }
        });
      })
      .finally(() => {
        inFlight.current = false;
      });
  });

  const errors = form.formState.errors;

  return (
    <form
      className="card form"
      aria-busy={form.formState.isSubmitting}
      onSubmit={(event) => void onSubmit(event)}
    >
      <h2>New task</h2>
      <div className="grid">
        <label className="field">
          <span>Title</span>
          <input
            {...form.register("title")}
            data-testid="title"
            placeholder="Ship the boilerplate"
            autoComplete="off"
            aria-invalid={errors.title ? true : undefined}
            aria-describedby={errors.title ? "title-error" : undefined}
          />
          {errors.title?.message !== undefined && (
            <small className="error" id="title-error" data-testid="title-error" role="alert">
              {errors.title.message}
            </small>
          )}
        </label>

        <label className="field">
          <span>Due</span>
          <input
            {...form.register("due")}
            data-testid="due"
            type="date"
            aria-invalid={errors.due ? true : undefined}
            aria-describedby={errors.due ? "due-error" : undefined}
          />
          {errors.due?.message !== undefined && (
            <small className="error" id="due-error" data-testid="due-error" role="alert">
              {errors.due.message}
            </small>
          )}
        </label>

        <label className="field">
          <span>Priority</span>
          <select
            {...form.register("priority")}
            data-testid="priority"
            aria-invalid={errors.priority ? true : undefined}
            aria-describedby={errors.priority ? "priority-error" : undefined}
          >
            {(Object.keys(priorityLabel) as ReadonlyArray<Priority>).map((key) => (
              <option key={key} value={key}>
                {priorityLabel[key]}
              </option>
            ))}
          </select>
          {errors.priority?.message !== undefined && (
            <small
              className="error"
              id="priority-error"
              data-testid="priority-error"
              role="alert"
            >
              {errors.priority.message}
            </small>
          )}
        </label>
      </div>
      <button
        type="submit"
        className="primary"
        data-testid="create-submit"
        disabled={form.formState.isSubmitting}
      >
        {form.formState.isSubmitting ? "Adding…" : "Add task"}
      </button>
    </form>
  );
}
