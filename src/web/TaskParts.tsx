/** How a task's parts look, shared by the list and the table. */
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import type { Priority, Task } from "../shared/tasks.ts";
import { priorityLabel } from "./format.ts";

export function PriorityLabel({ priority }: { readonly priority: Priority }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span
        aria-hidden="true"
        className={cn(
          "size-1.5 rounded-full",
          priority === "low" && "bg-priority-low",
          priority === "medium" && "bg-priority-medium",
          priority === "high" && "bg-priority-high",
        )}
      />
      {priorityLabel[priority]}
    </span>
  );
}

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
    <span
      className={cn(
        "font-medium",
        task.done && "text-muted-foreground line-through decoration-border",
        className,
      )}
      data-testid={testId}
    >
      {task.title}
    </span>
  );
}
