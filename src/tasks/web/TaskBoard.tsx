import { useNavigate, useRouter, useRouterState } from "@tanstack/react-router";
import { CircleAlertIcon, InfoIcon, PlusIcon, XIcon } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Alert, AlertAction, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { css } from "styled-system/css";
import { matchesQuery } from "../shared/query.ts";
import {
  NEW_TASK_DEFAULTS,
  PRIORITIES,
  resolveQuery,
  TEXT_MAX_LENGTH,
  TITLE_CONSTRAINTS,
  TITLE_REQUIRED,
  type Priority,
} from "../shared/rules.ts";
import type { TaskFilter, TaskPage } from "../shared/tasks.ts";
import { resultMessage } from "../../core/web/rpc-client.ts";
import { utcDateFromNow } from "../../core/web/platform.ts";
import { useHydrated } from "../../core/web/hydrated.ts";
import { tasksRpc } from "./api.ts";
import { isStale } from "./stale.ts";
import { priorityLabel } from "./format.ts";
import type { Track, TaskView } from "./TaskActions.tsx";
import { TaskPager, TaskToolbar } from "./TaskFilters.tsx";
import { notifyTasksChanged, subscribeTasksChanged } from "./tasks-channel.ts";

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

/**
 * The board over the route's page. The page is the server's answer to the
 * URL (the route loader, through the RPC): nothing on screen is a guess.
 * After a write the route reloads (`router.invalidate()`), and the written
 * row stays busy until the reloaded page is on screen, so its next write
 * carries the version that page holds.
 */
export function TaskBoard({
  page,
  filter,
  to,
  view: View,
}: {
  readonly page: TaskPage;
  readonly filter: TaskFilter;
  readonly to: "/" | "/table" | "/chat";
  readonly view: TaskView;
}) {
  const router = useRouter();
  const navigate = useNavigate();
  const [errors, setErrors] = useState<ReadonlyMap<string, string>>(new Map());
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const [refreshing, setRefreshing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  // Dim only while the rows on screen answer another URL than the current
  // one (a new filter or page is loading); reloading the same page after a
  // write is not news.
  const switching = useRouterState({
    select: (state) => state.location.href !== state.resolvedLocation?.href,
  });

  const setError = (subject: string, message: string | undefined) =>
    setErrors((current) => {
      const next = new Map(current);
      if (message === undefined) next.delete(subject);
      else next.set(subject, message);
      return next;
    });

  const mark = (subject: string, on: boolean) =>
    setBusy((current) => {
      const next = new Set(current);
      if (on) next.add(subject);
      else next.delete(subject);
      return next;
    });

  // `sync`: settle when the reloaded page is on screen. Without it a route
  // that has data reloads in the background and this resolves before it.
  const reload = () => router.invalidate({ sync: true });

  const refresh = () => {
    setRefreshing(true);
    void reload().finally(() => setRefreshing(false));
  };

  const track: Track = (subject, write) => {
    setError(subject, undefined);
    mark(subject, true);
    return write()
      .then((result) => {
        if (result._tag === "Success") notifyTasksChanged();
        else setError(subject, resultMessage(result));
        const changed =
          result._tag === "Success" || (result._tag === "Failure" && isStale(result.error));
        return (changed ? reload() : Promise.resolve()).then(() => result);
      })
      .finally(() => mark(subject, false));
  };

  useEffect(() => subscribeTasksChanged(() => void router.invalidate()), [router]);

  // A delete can leave `?page=N` past the last page: go to the last one.
  useEffect(() => {
    const last = Math.max(1, Math.ceil(page.total / page.pageSize));
    if (page.page > last) {
      void navigate({ to, search: { ...filter, page: last }, replace: true });
    }
  }, [page, filter, navigate, to]);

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
            {page.total}
          </span>
        </h1>
        <p className={css({ mt: "1", fontSize: "sm", color: "muted.foreground" })}>
          Rendered on the server from D1, read and written through Effect RPC.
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
        <TaskToolbar filter={filter} to={to} refreshing={refreshing} onRefresh={refresh} />

        {page.tasks.length === 0 ? (
          <State testId="empty" role="status">
            <p className={css({ fontWeight: "semibold", color: "foreground" })}>
              {filtered ? "Nothing matches" : "No tasks yet"}
            </p>
            <p>{filtered ? "Try another search or status." : "Add your first one above."}</p>
          </State>
        ) : (
          <div className={dimmed}>
            <View page={page} busy={busy} track={track} />
          </div>
        )}

        <TaskPager page={page} filter={filter} to={to} />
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

type FieldName = "title" | "due" | "priority";

/** What an invalid field says, from the browser's verdict on its constraints. */
const fieldMessage = (name: FieldName, validity: ValidityState): string =>
  name === "title"
    ? validity.tooLong
      ? `At most ${TEXT_MAX_LENGTH} characters`
      : TITLE_REQUIRED
    : name === "due"
      ? "Enter a due date"
      : "Choose a priority";

const FIELDS: ReadonlyArray<FieldName> = ["title", "due", "priority"];

const fieldsOf = (form: HTMLFormElement) =>
  FIELDS.flatMap((name) => {
    const field = form.elements.namedItem(name);
    return field instanceof HTMLInputElement || field instanceof HTMLSelectElement ? [field] : [];
  });

/**
 * The create form. Its fields carry the `CreateTaskInput` schema as HTML
 * constraints (`TITLE_CONSTRAINTS`, `type="date"`, the priority options), so
 * the browser validates as the user types; a field shows its message once it
 * was left or submitted, and updates on every keystroke after. The server
 * decodes the same input with the schema itself; `rules.test.ts` proves the
 * two accept the same titles.
 */
function CreateTaskForm({
  filter,
  track,
  onNotice,
}: {
  readonly filter: TaskFilter;
  readonly track: Track;
  readonly onNotice: (message: string | null) => void;
}) {
  const hydrated = useHydrated();
  const [due] = useState(() => utcDateFromNow(NEW_TASK_DEFAULTS.dueInDays));
  const [shown, setShown] = useState<Partial<Record<FieldName, string>>>({});
  const [submitting, setSubmitting] = useState(false);
  // A ref is synchronous; state alone can lose a fast double click.
  const inFlight = useRef(false);

  const judge = (field: HTMLInputElement | HTMLSelectElement) =>
    setShown((current) => ({
      ...current,
      [field.name]: field.validity.valid
        ? undefined
        : fieldMessage(field.name as FieldName, field.validity),
    }));

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    fieldsOf(form).forEach(judge);
    if (inFlight.current || !form.checkValidity()) return;
    inFlight.current = true;
    setSubmitting(true);
    onNotice(null);
    const value = (name: FieldName) =>
      fieldsOf(form).find((field) => field.name === name)?.value ?? "";
    const input = {
      title: value("title"),
      due: value("due"),
      priority: value("priority") as Priority,
    };
    void track("create", () => tasksRpc("CreateTask", { input, commandId: crypto.randomUUID() }))
      .then((result) => {
        if (result._tag !== "Success") return;
        const title = form.elements.namedItem("title");
        if (title instanceof HTMLInputElement) title.value = "";
        if (!matchesQuery(result.value, resolveQuery(filter))) {
          onNotice("Task created — it is hidden by the current filter.");
        }
      })
      .finally(() => {
        inFlight.current = false;
        setSubmitting(false);
      });
  };

  const live = {
    onBlur: (event: { readonly currentTarget: HTMLInputElement | HTMLSelectElement }) =>
      judge(event.currentTarget),
    onInput: (event: { readonly currentTarget: HTMLInputElement | HTMLSelectElement }) => {
      if (event.currentTarget.name in shown) judge(event.currentTarget);
    },
  };
  const invalid = (name: FieldName) => ({
    "aria-invalid": shown[name] !== undefined ? true : undefined,
    "aria-describedby": shown[name] !== undefined ? `${name}-error` : undefined,
  });
  const fieldError = (name: FieldName) =>
    shown[name] !== undefined ? (
      <FieldError id={`${name}-error`} data-testid={`${name}-error`} role="alert">
        {shown[name]}
      </FieldError>
    ) : null;

  return (
    <form
      className={createForm}
      data-testid="create-form"
      aria-label="New task"
      aria-busy={submitting}
      noValidate
      onSubmit={onSubmit}
    >
      <Field className={css({ smDown: { gridColumn: "span 2" } })}>
        <FieldLabel htmlFor="title">Title</FieldLabel>
        <Input
          id="title"
          name="title"
          {...TITLE_CONSTRAINTS}
          {...live}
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
          name="due"
          type="date"
          required
          defaultValue={due}
          {...live}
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
          name="priority"
          required
          defaultValue={NEW_TASK_DEFAULTS.priority}
          {...live}
          {...invalid("priority")}
          size="lg"
          data-testid="priority"
        >
          {PRIORITIES.map((key) => (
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
        disabled={!hydrated || submitting}
      >
        <PlusIcon />
        {submitting ? "Adding…" : "Add task"}
      </Button>
    </form>
  );
}
