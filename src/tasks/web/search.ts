import { parseFilter } from "../shared/rules.ts";
import type { TaskFilter } from "../shared/tasks.ts";
import { routeFailure } from "../../core/web/platform.ts";

/** The routes' `validateSearch`: the filter, or the route's error for a URL that is not one. */
export const validSearch = (raw: Record<string, unknown>): TaskFilter =>
  parseFilter(raw) ?? routeFailure("This address is not a task filter.");
