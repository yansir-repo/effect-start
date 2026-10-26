import { useAtomSet, useAtomValue } from "@effect/atom-react";
import { Exit } from "effect";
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
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";
import type { Task } from "../shared/tasks.ts";
import { deleteTask, setTaskLocked, toggleTask } from "./api.ts";

/**
 * Every write goes through one tracker: starting a write clears the previous
 * error, finishing it reports (message, stale-page refetch, other tabs). It
 * hands the exit back so the caller can react to its own outcome.
 */
export type Track = <A>(
  write: () => Promise<Exit.Exit<A, unknown>>,
) => Promise<Exit.Exit<A, unknown>>;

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
 * The row actions, shared by the list and the table. A row writes one thing at
 * a time — its next CAS needs the version the previous write produced — so a
 * click while a write is in flight is ignored rather than queued. That guard is
 * not shown: the optimistic value is already on screen.
 */
export function useTaskActions(task: Task, track: Track): TaskActions {
  const toggle = useAtomSet(toggleTask(task.id), { mode: "promiseExit" });
  const remove = useAtomSet(deleteTask(task.id), { mode: "promiseExit" });
  const lock = useAtomSet(setTaskLocked(task.id), { mode: "promiseExit" });
  const toggling = useAtomValue(toggleTask(task.id)).waiting;
  const deleting = useAtomValue(deleteTask(task.id)).waiting;
  const locking = useAtomValue(setTaskLocked(task.id)).waiting;
  const busy = toggling || deleting || locking;
  const provisional = task.id.startsWith("tmp:");
  const idle = !busy && !provisional;

  return {
    provisional,
    frozen: provisional || task.locked,
    toggle: () => {
      if (idle && !task.locked) void track(() => toggle(task.version));
    },
    setLocked: (locked) => {
      if (idle) void track(() => lock({ expectedVersion: task.version, locked }));
    },
    remove: () =>
      idle && !task.locked
        ? track(() => remove(task.version)).then(Exit.isSuccess)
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
      className="size-5 rounded-full"
      checked={task.done}
      disabled={actions.frozen}
      aria-label={`Toggle ${task.title}`}
      title={task.locked ? "Unlock to change" : undefined}
      data-testid={`toggle-${task.id}`}
      onCheckedChange={actions.toggle}
    />
  );
}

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
  const hidden = reveal
    ? "opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100"
    : undefined;
  return (
    <div className="flex items-center gap-0.5">
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={`${task.locked ? "Unlock" : "Lock"} ${task.title}`}
        aria-pressed={task.locked}
        title={task.locked ? "Unlock" : "Lock"}
        data-testid={`lock-${task.id}`}
        disabled={actions.provisional}
        className={cn(task.locked ? "bg-muted text-foreground" : ["text-muted-foreground", hidden])}
        onClick={() => actions.setLocked(!task.locked)}
      >
        {task.locked ? <LockIcon /> : <LockOpenIcon />}
      </Button>
      <AlertDialog>
        <AlertDialogTrigger asChild>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Delete ${task.title}`}
            title={task.locked ? "Unlock to delete" : "Delete"}
            data-testid={`delete-${task.id}`}
            disabled={actions.frozen}
            className={cn("text-muted-foreground hover:text-destructive", hidden)}
          >
            <Trash2Icon />
          </Button>
        </AlertDialogTrigger>
        <AlertDialogContent size="sm">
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
