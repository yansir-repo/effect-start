import { cn } from "@/lib/utils";
import type { Priority } from "../shared/tasks.ts";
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
