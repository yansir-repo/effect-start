import { useAtomRefresh, useAtomSet, useAtomValue } from "@effect/atom-react";
import { effectTsResolver } from "@hookform/resolvers/effect-ts";
import { useNavigate } from "@tanstack/react-router";
import { DateTime, Exit, Option } from "effect";
import { AsyncResult } from "effect/reactivity";
import { CircleAlertIcon, InfoIcon, Loader2Icon, PlusIcon, XIcon } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useForm } from "react-hook-form";
import { Alert, AlertAction, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { css } from "styled-system/css";
import { matchesQuery } from "../shared/query.ts";
import {
  CreateTaskInput,
  resolveQuery,
  sameQuery,
  type Priority,
  type Task,
  type TaskFilter,
} from "../shared/tasks.ts";
import { createTask, optimisticPage, pageAtom } from "./api.ts";
import { failureMessage, isStale } from "./errors.ts";
import { formatDue, priorityLabel } from "./format.ts";
import { useHydrated } from "./hydrated.ts";
import { PriorityLabel, TaskTitle } from "./TaskParts.tsx";
import { TaskCheckbox, TaskRowActions, useTaskActions, type Track } from "./TaskActions.tsx";
import { TaskPager, TaskToolbar } from "./TaskFilters.tsx";
import { TaskTable } from "./TaskTable.tsx";
import { notifyTasksChanged, subscribeTasksChanged } from "./tasks-channel.ts";

export type BoardView = "list" | "table";

type FormValues = typeof CreateTaskInput.Encoded;
type SubmitValues = typeof CreateTaskInput.Type;

const board = css({
  mx: "auto",
  display: "grid",
  maxWidth: "3xl",
  gap: "4",
  px: "5",
  pt: "10",
  pb: "16",
  smDown: { pt: "6" },
});

/** The list dims (after a beat) only while it answers another URL. */
const dimmed = css({
  transitionProperty: "opacity",
  transitionDuration: "normal",
  _switching: { opacity: "dim", transitionDelay: "normal" },
});

const row = css({
  display: "grid",
  minHeight: "16",
  gridTemplateColumns: "auto minmax(0, 1fr) auto",
  alignItems: "center",
  gap: "3.5",
  py: "2.5",
  pr: "3",
  pl: "4",
  transitionProperty: "background-color",
  transitionDuration: "normal",
  _hover: { bg: "muted/40" },
  "& + &": { borderTopWidth: "thin" },
  _provisional: {
    animation: "pulse",
    bgGradient: "to-r",
    gradientFrom: "transparent",
    gradientVia: "accent",
    gradientTo: "transparent",
  },
});

const createForm = css({
  display: "grid",
  gridTemplateColumns: "minmax(0, 1fr) 10rem 8rem auto",
  alignItems: "start",
  gap: "2.5",
  borderRadius: "xl",
  borderWidth: "thin",
  bg: "card",
  p: "3",
  boxShadow: "sm",
  smDown: { gridTemplateColumns: "repeat(2, minmax(0, 1fr))" },
});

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
  const [errors, setErrors] = useState<ReadonlyMap<string, string>>(new Map());
  const [notice, setNotice] = useState<string | null>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const loaded = Option.getOrUndefined(AsyncResult.value(shown));
  const page = loaded?.page;
  // The server's rows, to write from (see `useTaskActions`).
  const served = Option.getOrUndefined(AsyncResult.value(source))?.page.tasks;
  const confirmed = useMemo(
    () => new Map((served ?? []).map((task) => [task.id, task] as const)),
    [served],
  );
  const loadError = AsyncResult.isFailure(shown)
    ? failureMessage(shown.cause, "Could not load tasks.")
    : undefined;

  const setError = (subject: string, message: string | undefined) =>
    setErrors((current) => {
      const next = new Map(current);
      if (message === undefined) next.delete(subject);
      else next.set(subject, message);
      return next;
    });

  const track: Track = (subject, write) => {
    setError(subject, undefined);
    return write().then((exit) => {
      if (Exit.isSuccess(exit)) {
        notifyTasksChanged();
      } else {
        setError(subject, failureMessage(exit.cause));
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
  const query = resolveQuery(filter);
  const filtered = query.q !== "" || query.status !== undefined;

  return (
    <main className={board}>
      <header className={css({ mb: "2" })}>
        <h1
          className={css({
            display: "flex",
            alignItems: "baseline",
            gap: "2.5",
            fontSize: "3xl",
            lineHeight: "tight",
            fontWeight: "semibold",
            letterSpacing: "tight",
          })}
        >
          Tasks
          <span
            className={css({
              fontFamily: "mono",
              fontSize: "lg",
              fontWeight: "medium",
              color: "muted.foreground",
              fontVariantNumeric: "tabular-nums",
            })}
            data-testid="task-count"
            aria-live="polite"
          >
            {page?.total ?? 0}
          </span>
        </h1>
        <p className={css({ mt: "1", fontSize: "sm", color: "muted.foreground" })}>
          Rendered on the server from D1, cached in an Effect Atom, written through Effect RPC.
        </p>
      </header>

      <CreateTaskForm filter={filter} track={track} onNotice={setNotice} />

      {notice !== null && (
        <Banner tone="info" testId="notice" onDismiss={() => setNotice(null)}>
          {notice}
        </Banner>
      )}
      {[...errors].map(([subject, message]) => (
        <Banner
          key={subject}
          tone="error"
          testId="error"
          onDismiss={() => setError(subject, undefined)}
        >
          {message}
        </Banner>
      ))}

      <section
        className={css({
          overflow: "hidden",
          borderRadius: "xl",
          borderWidth: "thin",
          bg: "card",
          boxShadow: "sm",
        })}
        aria-busy={switching}
        data-switching={switching || undefined}
      >
        <TaskToolbar filter={filter} to={to} refreshing={source.waiting} onRefresh={refresh} />

        {loadError !== undefined && (
          <State testId="load-error" role="alert">
            <p>{loadError}</p>
            <Button variant="outline" onClick={refresh}>
              Try again
            </Button>
          </State>
        )}
        {page === undefined && loadError === undefined && (
          <State testId="loading" aria-live="polite">
            <Loader2Icon
              className={css({ width: "4", height: "4", animation: "spin" })}
              aria-hidden="true"
            />{" "}
            Loading tasks…
          </State>
        )}
        {page !== undefined && page.tasks.length === 0 && (
          <State testId="empty" role="status">
            <p className={css({ fontWeight: "semibold", color: "foreground" })}>
              {filtered ? "Nothing matches" : "No tasks yet"}
            </p>
            <p>{filtered ? "Try another search or status." : "Add your first one above."}</p>
          </State>
        )}

        {page !== undefined && page.tasks.length > 0 && (
          <div className={dimmed}>
            {view === "table" ? (
              <TaskTable
                tasks={page.tasks}
                total={page.total}
                page={page.page}
                pageSize={page.pageSize}
                confirmed={confirmed}
                track={track}
              />
            ) : (
              <ul
                className={css({ outline: "none" })}
                data-testid="tasks"
                ref={listRef}
                tabIndex={-1}
                aria-label="Tasks"
              >
                {page.tasks.map((task) => (
                  <TaskRow
                    key={task.id}
                    task={task}
                    confirmed={confirmed.get(task.id)}
                    track={track}
                    onDeleted={() => listRef.current?.focus()}
                  />
                ))}
              </ul>
            )}
          </div>
        )}

        {page !== undefined && <TaskPager page={page} filter={filter} to={to} />}
      </section>
    </main>
  );
}

function Banner({
  tone,
  testId,
  onDismiss,
  children,
}: {
  readonly tone: "info" | "error";
  readonly testId: string;
  readonly onDismiss: () => void;
  readonly children: ReactNode;
}) {
  return (
    <Alert
      variant={tone === "error" ? "destructive" : "info"}
      data-testid={testId}
      role={tone === "error" ? "alert" : "status"}
    >
      {tone === "error" ? <CircleAlertIcon /> : <InfoIcon />}
      <AlertDescription>{children}</AlertDescription>
      <AlertAction>
        <Button variant="ghost" size="iconXs" aria-label="Dismiss" onClick={onDismiss}>
          <XIcon />
        </Button>
      </AlertAction>
    </Alert>
  );
}

function State({
  testId,
  children,
  ...aria
}: {
  readonly testId: string;
  readonly children: ReactNode;
  readonly role?: "alert" | "status";
  readonly "aria-live"?: "polite";
}) {
  return (
    <div
      className={css({
        display: "grid",
        justifyItems: "center",
        gap: "2",
        px: "4",
        py: "12",
        textAlign: "center",
        fontSize: "sm",
        color: "muted.foreground",
      })}
      data-testid={testId}
      {...aria}
    >
      {children}
    </div>
  );
}

function TaskRow({
  task,
  confirmed,
  track,
  onDeleted,
}: {
  readonly task: Task;
  readonly confirmed: Task | undefined;
  readonly track: Track;
  readonly onDeleted: () => void;
}) {
  const actions = useTaskActions(task, confirmed, track);
  return (
    <li
      className={row}
      data-row
      data-provisional={actions.provisional || undefined}
      data-done={task.done || undefined}
      data-locked={task.locked || undefined}
      data-testid={`task-${task.id}`}
    >
      <TaskCheckbox task={task} actions={actions} />
      <div className={css({ display: "grid", minWidth: "0", gap: "0.5" })}>
        <TaskTitle task={task} className={css({ overflowWrap: "anywhere" })} testId="task-title" />
        <span
          className={css({
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            columnGap: "3",
            rowGap: "1",
            fontSize: "xs",
            color: "muted.foreground",
          })}
        >
          <PriorityLabel priority={task.priority} />
          <span>Due {formatDue(task.due)}</span>
          {task.locked && <Badge variant="secondary">Locked</Badge>}
          {actions.provisional && <Badge variant="outline">Saving…</Badge>}
        </span>
      </div>
      <TaskRowActions task={task} actions={actions} reveal onDeleted={onDeleted} />
    </li>
  );
}

/** A week out, as the `<input type="date">` value. */
const defaultDue = (): string =>
  DateTime.formatIsoDate(DateTime.add(DateTime.nowUnsafe(), { days: 7 }));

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
  const hydrated = useHydrated();
  const [defaults] = useState<FormValues>(() => ({
    title: "",
    due: defaultDue(),
    priority: "medium",
  }));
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
    return track("create", () => create({ input, commandId: crypto.randomUUID(), filter }))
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
  const invalid = (name: keyof FormValues) => ({
    "aria-invalid": errors[name] ? true : undefined,
    "aria-describedby": errors[name] ? `${name}-error` : undefined,
  });
  const fieldError = (name: keyof FormValues) =>
    errors[name]?.message !== undefined ? (
      <FieldError id={`${name}-error`} data-testid={`${name}-error`} role="alert">
        {errors[name].message}
      </FieldError>
    ) : null;

  return (
    <form
      className={createForm}
      data-testid="create-form"
      aria-label="New task"
      aria-busy={form.formState.isSubmitting}
      onSubmit={(event) => void onSubmit(event)}
    >
      <Field className={css({ smDown: { gridColumn: "span 2" } })}>
        <FieldLabel htmlFor="title">Title</FieldLabel>
        <Input
          id="title"
          {...form.register("title")}
          {...invalid("title")}
          size="lg"
          data-testid="title"
          placeholder="What needs doing?"
          autoComplete="off"
        />
        {fieldError("title")}
      </Field>
      <Field>
        <FieldLabel htmlFor="due">Due</FieldLabel>
        <Input
          id="due"
          type="date"
          {...form.register("due")}
          {...invalid("due")}
          size="lg"
          data-testid="due"
        />
        {fieldError("due")}
      </Field>
      <Field>
        <FieldLabel htmlFor="priority">Priority</FieldLabel>
        <NativeSelect
          id="priority"
          {...form.register("priority")}
          {...invalid("priority")}
          size="lg"
          data-testid="priority"
        >
          {(Object.keys(priorityLabel) as ReadonlyArray<Priority>).map((key) => (
            <NativeSelectOption key={key} value={key}>
              {priorityLabel[key]}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        {fieldError("priority")}
      </Field>
      <Button
        type="submit"
        size="lg"
        className={css({ mt: "5", smDown: { gridColumn: "span 2", mt: "0" } })}
        data-testid="create-submit"
        disabled={!hydrated || form.formState.isSubmitting}
      >
        <PlusIcon />
        {form.formState.isSubmitting ? "Adding…" : "Add task"}
      </Button>
    </form>
  );
}
