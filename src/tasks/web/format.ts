import { formatDate } from "../../core/shared/locale.ts";
import type { Priority } from "../shared/rules.ts";

export const priorityLabel: Record<Priority, string> = {
  low: "Low",
  medium: "Medium",
  high: "High",
};

/** Locale-aware date; the UTC calendar date is the contract, not the host zone. */
export const formatDue = (iso: string): string => formatDate(iso);
