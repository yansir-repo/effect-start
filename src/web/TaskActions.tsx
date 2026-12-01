import { useAtomSet, useAtomValue } from "@effect/atom-react";
import { Exit, Option } from "effect";
import { AsyncResult } from "effect/reactivity";
import { LockIcon, LockOpenIcon, Trash2Icon } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import type { ReactNode } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { Toggle } from "@/components/ui/toggle";
import { css, cx } from "styled-system/css";
import { newestTask, sameShown, type Task, type TaskPage } from "../shared/tasks.ts";
import { deleteTask, setTaskLocked, toggleTask } from "./api.ts";

/**
 * Every write goes through one tracker, keyed by its subject (a task id, or
 * "create"): starting a write clears that subject's error, finishing it reports
 * (message, stale-page refetch, other tabs). Errors of different subjects
 * coexist. It hands the exit back so the caller can react to its own outcome.
 */
export type Track = <A>(
  subject: string,
  write: () => Promise<Exit.Exit<A, unknown>>,
) => Promise<Exit.Exit<A, unknown>>;

/**
 * What a view of the board renders from: the shown page, the server's rows to
 * write from (`confirmed`) and the write tracker. A route chooses its view, so
 * a view's dependencies load only with the route that renders it.
 */
export interface TaskViewProps {
  readonly page: TaskPage;
  readonly confirmed: ReadonlyMap<string, Task>;
  readonly track: Track;
}

export type TaskView = (props: TaskViewProps) => ReactNode;

export interface TaskActions {
  /** A provisional (`tmp:`) row: not on the server yet, so nothing to write. */
  readonly provisional: boolean;
  /** Toggle and delete are refused: provisional, or locked. */
  readonly frozen: boolean;
  readonly toggle: () => void;
  readonly setLocked: (locked: boolean) => void;
  /** Resolves `true` iff the row was deleted. */
  readonly remove: () => Promise<boolean>;
}

/**
 * The row actions, shared by the list and the table.
 *
 * `task` is what the row shows (optimistic). The server's row is the newest
 * snapshot this client has: the page's row (`confirmed`) or the row a toggle or
 * lock write returned, whichever has the higher version; versions are
 * server-authored and increase with every write. Writes carry its version.
 * The row is writable once its last write has returned and what it shows is
 * that row's state; it does not wait for the page refetch. While a write is in
 * flight, or the shown row differs from the server's, clicks are ignored rather
 * than queued: the next CAS needs the version the previous write produced. That
 * guard is not shown, the optimistic value is already on screen.
 */
export function useTaskActions(task: Task, confirmed: Task | undefined, track: Track): TaskActions {
  const toggle = useAtomSet(toggleTask(task.id), { mode: "promiseExit" });
  const remove = useAtomSet(deleteTask(task.id), { mode: "promiseExit" });
  const lock = useAtomSet(setTaskLocked(task.id), { mode: "promiseExit" });
  const toggled = useAtomValue(toggleTask(task.id));
  const deleting = useAtomValue(deleteTask(task.id)).waiting;
  const locked = useAtomValue(setTaskLocked(task.id));
  const provisional = task.id.startsWith("tmp:");
  const known = newestTask([
    confirmed,
    Option.getOrUndefined(AsyncResult.value(toggled)),
    Option.getOrUndefined(AsyncResult.value(locked)),
  ]);
  const server =
    !toggled.waiting &&
    !deleting &&
    !locked.waiting &&
    known !== undefined &&
    sameShown(task, known)
      ? known
      : undefined;

  return {
    provisional,
    frozen: provisional || task.locked,
    toggle: () => {
      if (server !== undefined && !server.locked) void track(task.id, () => toggle(server.version));
    },
    setLocked: (locked) => {
      if (server !== undefined) {
        void track(task.id, () => lock({ expectedVersion: server.version, locked }));
      }
    },
    remove: () =>
      server !== undefined && !server.locked
        ? track(task.id, () => remove(server.version)).then(Exit.isSuccess)
        : Promise.resolve(false),
  };
}

export function TaskCheckbox({
  task,
  actions,
}: {
  readonly task: Task;
  readonly actions: TaskActions;
}) {
  return (
    <Checkbox
      checked={task.done}
      disabled={actions.frozen}
      label={`Toggle ${task.title}`}
      title={task.locked ? "Unlock to change" : undefined}
      data-testid={`toggle-${task.id}`}
      onCheckedChange={actions.toggle}
    />
  );
}

/**
 * Hidden until the row (`data-row`) is hovered or the control is focused;
 * always shown on touch, and while on (a locked row's lock).
 */
const revealed = css({
  opacity: "hidden",
  _rowHover: { opacity: "visible" },
  _focusVisible: { opacity: "visible" },
  _pointerCoarse: { opacity: "visible" },
  _on: { opacity: "visible" },
});

/** Lock/unlock and a confirmed delete. `reveal` hides them until row hover. */
export function TaskRowActions({
  task,
  actions,
  reveal = false,
  onDeleted,
}: {
  readonly task: Task;
  readonly actions: TaskActions;
  readonly reveal?: boolean;
  readonly onDeleted?: () => void;
}) {
  return (
    <div className={css({ display: "flex", alignItems: "center", gap: "0.5" })}>
      <Toggle
        size="icon"
        pressed={task.locked}
        aria-label={`${task.locked ? "Unlock" : "Lock"} ${task.title}`}
        title={task.locked ? "Unlock" : "Lock"}
        data-testid={`lock-${task.id}`}
        disabled={actions.provisional}
        className={cx(reveal && revealed)}
        onPressedChange={actions.setLocked}
      >
        {task.locked ? <LockIcon /> : <LockOpenIcon />}
      </Toggle>
      <AlertDialog>
        <AlertDialogTrigger asChild>
          <Button
            variant="ghost"
            size="iconSm"
            aria-label={`Delete ${task.title}`}
            title={task.locked ? "Unlock to delete" : "Delete"}
            data-testid={`delete-${task.id}`}
            disabled={actions.frozen}
            className={cx(
              css({ color: "muted.foreground", _hover: { color: "destructive" } }),
              reveal && revealed,
            )}
          >
            <Trash2Icon />
          </Button>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this task?</AlertDialogTitle>
            <AlertDialogDescription>“{task.title}” will be removed.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid={`cancel-delete-${task.id}`}>Keep</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              aria-label={`Confirm delete ${task.title}`}
              data-testid={`confirm-delete-${task.id}`}
              onClick={() =>
                void actions.remove().then((deleted) => {
                  if (deleted) onDeleted?.();
                })
              }
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
