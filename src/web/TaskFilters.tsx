import { Link, useNavigate } from "@tanstack/react-router";
import { useDebouncedValue } from "@tanstack/react-pacer";
import { useEffect, useState } from "react";
import type { TaskFilter } from "../shared/tasks.ts";

/**
 * URL is the filter state. The text box is local and debounced with Pacer;
 * status and page changes are plain links so back/forward and sharing work.
 */
export function TaskFilters({
  filter,
  total,
  to,
}: {
  readonly filter: TaskFilter;
  readonly total: number;
  readonly to: "/" | "/table";
}) {
  const page = filter.page ?? 1;
  const pageSize = filter.pageSize ?? 20;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const [q, setQ] = useState(filter.q ?? "");
  const [debounced] = useDebouncedValue(q, { wait: 300 });
  const navigate = useNavigate();

  useEffect(() => {
    // Back/forward can change the URL's q without this component unmounting.
    setQ(filter.q ?? "");
  }, [filter.q]);

  useEffect(() => {
    const next = debounced.trim();
    if (next === (filter.q ?? "")) return;
    void navigate({
      to,
      search: { ...filter, q: next === "" ? undefined : next, page: 1 },
    });
  }, [debounced, filter, navigate, to]);

  const statusLink = (status: TaskFilter["status"]) => ({
    ...filter,
    status,
    page: 1,
  });

  return (
    <section className="filters" data-testid="filters">
      <div className="filter-row">
        <label className="field search">
          <span>Search</span>
          <input
            data-testid="search"
            value={q}
            placeholder="Title contains…"
            onChange={(event) => setQ(event.currentTarget.value)}
          />
        </label>
        <div className="segmented" role="group" aria-label="Status">
          <Link
            to={to}
            search={statusLink(undefined)}
            data-testid="status-all"
            aria-current={filter.status === undefined ? "page" : undefined}
            className={filter.status === undefined ? "active" : ""}
          >
            All
          </Link>
          <Link
            to={to}
            search={statusLink("open")}
            data-testid="status-open"
            aria-current={filter.status === "open" ? "page" : undefined}
            className={filter.status === "open" ? "active" : ""}
          >
            Open
          </Link>
          <Link
            to={to}
            search={statusLink("done")}
            data-testid="status-done"
            aria-current={filter.status === "done" ? "page" : undefined}
            className={filter.status === "done" ? "active" : ""}
          >
            Done
          </Link>
        </div>
      </div>

      <div className="pager">
        <span data-testid="page-info" aria-live="polite">
          Page {page} / {pages} · {total} task{total === 1 ? "" : "s"}
        </span>
        <div className="pager-buttons">
          {page > 1 ? (
            <Link
              to={to}
              search={{ ...filter, page: page - 1 }}
              data-testid="prev-page"
            >
              Previous
            </Link>
          ) : (
            <span className="disabled">Previous</span>
          )}
          {page < pages ? (
            <Link
              to={to}
              search={{ ...filter, page: page + 1 }}
              data-testid="next-page"
            >
              Next
            </Link>
          ) : (
            <span className="disabled">Next</span>
          )}
        </div>
      </div>
    </section>
  );
}
