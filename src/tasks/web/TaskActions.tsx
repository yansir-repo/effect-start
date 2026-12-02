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
import type { Task, TaskPage } from "../shared/tasks.ts";
import type { RpcResult } from "../../core/web/rpc-client.ts";
import { tasksRpc } from "./api.ts";

/**
 * Every write goes through one tracker, keyed by its subject (a task id, or
 * "create"): starting a write clears that subject's error and marks it busy;
 * finishing it reports (message, page reload, other tabs) and the subject
 * stays busy until the reloaded page is on screen. Errors of different
 * subjects coexist. It hands the result back so the caller can react to it.
 */
export type Track = <A, E extends { readonly _tag: string }>(
  subject: string,
  write: () => Promise<RpcResult<A, E>>,
) => Promise<RpcResult<A, E>>;

/**
 * What a view of the board renders from: the server's page, the subjects
 * with a write in flight (`busy`) and the write tracker. A route chooses its
 * view, so a view's dependencies load only with the route that renders it.
 */
export interface TaskViewProps {
  readonly page: TaskPage;
  readonly busy: ReadonlySet<string>;
  readonly track: Track;
}

export type TaskView = (props: TaskViewProps) => ReactNode;

export interface TaskActions {
  /** A write of this row has not settled (written and reloaded): its controls wait. */
  readonly pending: boolean;
  /** Toggle and delete are refused: pending, or locked. */
  readonly frozen: boolean;
  readonly toggle: () => void;
  readonly setLocked: (locked: boolean) => void;
  /** Resolves `true` iff the row was deleted. */
  readonly remove: () => Promise<boolean>;
}

/**
 * The row actions, shared by the list and the table.
 *
 * `task` is the server's row: the page shows nothing the server has not
 * answered, so its `version` is the one a write must carry. While a write of
 * the row is pending the row's controls are disabled, so no second write is
 * sent with a version the first one superseded.
 */
export function useTaskActions(task: Task, busy: ReadonlySet<string>, track: Track): TaskActions {
  const pending = busy.has(task.id);
  const frozen = pending || task.locked;
  const target = { id: task.id, expectedVersion: task.version };
  return {
    pending,
    frozen,
    toggle: () => {
      if (!frozen) void track(task.id, () => tasksRpc("ToggleTask", target));
    },
    setLocked: (locked) => {
      if (!pending) void track(task.id, () => tasksRpc("SetTaskLocked", { ...target, locked }));
    },
    remove: () =>
      frozen
        ? Promise.resolve(false)
        : track(task.id, () => tasksRpc("DeleteTask", target)).then(
            (result) => result._tag === "Success",
          ),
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
        disabled={actions.pending}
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
