import {
  RegistryContext,
  useAtomInitialValues,
  useAtomSet,
  useAtomValue,
} from "@effect/atom-react";
import { effectTsResolver } from "@hookform/resolvers/effect-ts";
import { Exit } from "effect";
import { AsyncResult } from "effect/reactivity";
import { useContext, useEffect, useState } from "react";
import { useForm } from "react-hook-form";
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
import { errorText } from "./errors.ts";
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
  const [error, setError] = useState<string | null>(null);
  const tasks = AsyncResult.isSuccess(result) ? result.value : [];

  // A new URL/filter gives a new loader page; replace the cache with it.
  useEffect(() => {
    registry.set(tasksState, AsyncResult.success(initialPage.tasks));
    registry.set(totalState, initialPage.total);
  }, [registry, initialPage]);

  const reload = (): Promise<void> =>
    load(filter).then((exit) => {
      if (Exit.isFailure(exit)) setError(errorText(exit.cause));
      else setError(null);
    });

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

      <CreateTaskForm onError={setError} onReload={reload} />

      {error !== null && (
        <p className="error" data-testid="error" role="alert">
          {error}
        </p>
      )}

      <section className="card">
        <div className="row between">
          <h2>
            Your tasks <span className="count" data-testid="task-count">{total}</span>
          </h2>
          <button
            type="button"
            className="ghost"
            data-testid="refresh"
            onClick={() => void reload()}
          >
            Refresh
          </button>
        </div>

        {AsyncResult.isInitial(result) && (
          <p data-testid="loading">Loading…</p>
        )}
        {AsyncResult.isFailure(result) && (
          <p className="error" data-testid="load-error">
            {errorText(result.cause, "Could not load tasks.")}
          </p>
        )}
        {AsyncResult.isSuccess(result) && tasks.length === 0 && (
          <p data-testid="empty">No tasks yet. Add one above.</p>
        )}

        {view === "table" ? (
          <TaskTable
            tasks={tasks}
            total={total}
            page={filter.page ?? 1}
            pageSize={filter.pageSize ?? 20}
          />
        ) : (
          <ul className="tasks" data-testid="tasks">
            {tasks.map((task) => (
              <TaskRow key={task.id} task={task} onError={setError} onReload={reload} />
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}

function TaskRow({
  task,
  onError,
  onReload,
}: {
  readonly task: Task;
  readonly onError: (message: string | null) => void;
  readonly onReload: () => Promise<void>;
}) {
  const toggle = useAtomSet(toggleTask, { mode: "promiseExit" });
  const remove = useAtomSet(deleteTaskOptimistic, { mode: "promiseExit" });
  const pending = task.id.startsWith("tmp:");

  const onToggle = (): Promise<void> => {
    onError(null);
    return toggle({
      payload: { id: task.id, expectedVersion: task.version },
    }).then((exit) => {
      if (Exit.isFailure(exit)) {
        onError(errorText(exit.cause));
        return;
      }
      return onReload();
    });
  };

  const onDelete = (): Promise<void> => {
    onError(null);
    return remove({
      payload: { id: task.id, expectedVersion: task.version },
    }).then((exit) => {
      if (Exit.isFailure(exit)) {
        onError(errorText(exit.cause));
        return;
      }
      return onReload();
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
      <button
        type="button"
        className="ghost danger"
        aria-label={`Delete ${task.title}`}
        data-testid={`delete-${task.id}`}
        disabled={pending}
        onClick={() => void onDelete()}
      >
        Delete
      </button>
    </li>
  );
}

function CreateTaskForm({
  onError,
  onReload,
}: {
  readonly onError: (message: string | null) => void;
  readonly onReload: () => Promise<void>;
}) {
  const create = useAtomSet(createTaskOptimistic, { mode: "promiseExit" });
  const form = useForm<FormValues, unknown, SubmitValues>({
    resolver: effectTsResolver(CreateTaskInput, undefined, { mode: "async" }),
    defaultValues: DEFAULTS,
    mode: "onSubmit",
  });

  const onSubmit = form.handleSubmit((values) => {
    // Clear the form with the optimistic row, not after the reload.
    const previous = form.getValues();
    onError(null);
    form.reset(DEFAULTS);
    return create({
      payload: { input: values, commandId: crypto.randomUUID() },
    }).then((exit) => {
      if (Exit.isFailure(exit)) {
        onError(errorText(exit.cause));
        // The optimistic row is rolled back; give the typed values back.
        form.reset(previous);
        return;
      }
      return onReload();
    });
  });

  const errors = form.formState.errors;

  return (
    <form className="card form" onSubmit={(event) => void onSubmit(event)}>
      <h2>New task</h2>
      <div className="grid">
        <label className="field">
          <span>Title</span>
          <input
            {...form.register("title")}
            data-testid="title"
            placeholder="Ship the boilerplate"
            autoComplete="off"
          />
          {errors.title?.message !== undefined && (
            <small className="error" data-testid="title-error">
              {errors.title.message}
            </small>
          )}
        </label>

        <label className="field">
          <span>Due</span>
          <input {...form.register("due")} data-testid="due" type="date" />
          {errors.due?.message !== undefined && (
            <small className="error" data-testid="due-error">
              {errors.due.message}
            </small>
          )}
        </label>

        <label className="field">
          <span>Priority</span>
          <select {...form.register("priority")} data-testid="priority">
            {(Object.keys(priorityLabel) as ReadonlyArray<Priority>).map((key) => (
              <option key={key} value={key}>
                {priorityLabel[key]}
              </option>
            ))}
          </select>
          {errors.priority?.message !== undefined && (
            <small className="error" data-testid="priority-error">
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
