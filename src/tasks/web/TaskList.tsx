import { useRef } from "react";
import { Badge } from "@/components/ui/badge";
import { css } from "styled-system/css";
import type { Task } from "../shared/tasks.ts";
import { formatDue } from "./format.ts";
import { PriorityLabel, TaskTitle } from "./TaskParts.tsx";
import {
  TaskCheckbox,
  TaskRowActions,
  useTaskActions,
  type TaskViewProps,
  type Track,
} from "./TaskActions.tsx";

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

/**
 * The list view (`/`). After a delete, focus returns to the list so the
 * keyboard user is not left on a removed row.
 */
export function TaskList({ page, confirmed, track }: TaskViewProps) {
  const listRef = useRef<HTMLUListElement>(null);
  return (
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
  );
}
