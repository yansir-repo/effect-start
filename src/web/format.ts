import type { Priority } from "../shared/tasks.ts";

export const priorityLabel: Record<Priority, string> = {
  low: "Low",
  medium: "Medium",
  high: "High",
};

/** `2026-12-31T00:00:00.000Z` → `2026-12-31`. */
export const formatDue = (iso: string): string => iso.slice(0, 10);
