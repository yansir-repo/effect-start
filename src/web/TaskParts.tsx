/** How a task's parts look, shared by the list and the table. */
import type { ReactNode } from "react";
import { css, cx } from "styled-system/css";
import type { Priority, Task } from "../shared/tasks.ts";
import { priorityLabel } from "./format.ts";

const dot = css({ width: "1.5", height: "1.5", borderRadius: "full" });
const dotColor: Record<Priority, string> = {
  low: css({ bg: "priority.low" }),
  medium: css({ bg: "priority.medium" }),
  high: css({ bg: "priority.high" }),
};

export function PriorityLabel({ priority }: { readonly priority: Priority }) {
  return (
    <span className={css({ display: "inline-flex", alignItems: "center", gap: "1.5" })}>
      <span aria-hidden="true" className={cx(dot, dotColor[priority])} />
      {priorityLabel[priority]}
    </span>
  );
}

/** Struck through when done: `data-done` on the title is the state. */
const title = css({
  fontWeight: "medium",
  _done: {
    color: "muted.foreground",
    textDecorationLine: "line-through",
    textDecorationColor: "border",
  },
});

export function TaskTitle({
  task,
  className,
  testId,
}: {
  readonly task: Pick<Task, "title" | "done">;
  readonly className?: string;
  readonly testId?: string;
}): ReactNode {
  return (
    <span className={cx(title, className)} data-done={task.done || undefined} data-testid={testId}>
      {task.title}
    </span>
  );
}
