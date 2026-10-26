import { Link, useNavigate } from "@tanstack/react-router";
import { useDebouncedValue } from "@tanstack/react-pacer";
import { useEffect, useState } from "react";
import type { TaskFilter, TaskPage, TaskStatus } from "../shared/tasks.ts";

type To = "/" | "/table";

const STATUSES: ReadonlyArray<readonly [TaskStatus | undefined, string]> = [
  [undefined, "All"],
  ["open", "Open"],
  ["done", "Done"],
];

/**
 * URL is the filter state. The text box is local and debounced with Pacer;
 * status and page changes are plain links so back/forward and sharing work.
 */
export function TaskToolbar({
  filter,
  to,
  refreshing,
  onRefresh,
}: {
  readonly filter: TaskFilter;
  readonly to: To;
  readonly refreshing: boolean;
  readonly onRefresh: () => void;
}) {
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

  return (
    <div className="toolbar" data-testid="filters">
      <label className="search">
        <SearchIcon />
        <span className="visually-hidden">Search tasks</span>
        <input
          type="search"
          data-testid="search"
          value={q}
          placeholder="Search tasks"
          onChange={(event) => setQ(event.currentTarget.value)}
        />
      </label>
      <div className="segmented" role="group" aria-label="Status">
        {STATUSES.map(([status, label]) => (
          <Link
            key={label}
            to={to}
            search={{ ...filter, status, page: 1 }}
            data-testid={`status-${status ?? "all"}`}
            aria-current={filter.status === status ? "page" : undefined}
          >
            {label}
          </Link>
        ))}
      </div>
      <button
        type="button"
        className="icon-button"
        data-testid="refresh"
        aria-label="Refresh"
        title="Refresh"
        disabled={refreshing}
        aria-busy={refreshing}
        onClick={onRefresh}
      >
        <RefreshIcon spinning={refreshing} />
      </button>
    </div>
  );
}

/** The pager reads the server's page, so its bounds are the server's. */
export function TaskPager({
  page,
  filter,
  to,
}: {
  readonly page: TaskPage;
  readonly filter: TaskFilter;
  readonly to: To;
}) {
  const pages = Math.max(1, Math.ceil(page.total / page.pageSize));
  const first = page.total === 0 ? 0 : (page.page - 1) * page.pageSize + 1;
  const last = Math.min(page.total, page.page * page.pageSize);
  return (
    <nav className="pager" aria-label="Pagination">
      <span className="pager-info" data-testid="page-info" aria-live="polite">
        Page {page.page} of {pages}
        <span className="pager-range">
          {" · "}
          {first}–{last} of {page.total}
        </span>
      </span>
      <div className="pager-buttons">
        <PageLink to={to} search={{ ...filter, page: page.page - 1 }} enabled={page.page > 1} testId="prev-page">
          ← Previous
        </PageLink>
        <PageLink to={to} search={{ ...filter, page: page.page + 1 }} enabled={page.page < pages} testId="next-page">
          Next →
        </PageLink>
      </div>
    </nav>
  );
}

function PageLink({
  to,
  search,
  enabled,
  testId,
  children,
}: {
  readonly to: To;
  readonly search: TaskFilter;
  readonly enabled: boolean;
  readonly testId: string;
  readonly children: string;
}) {
  return enabled ? (
    <Link to={to} search={search} className="button ghost small" data-testid={testId}>
      {children}
    </Link>
  ) : (
    <span className="button ghost small" aria-disabled="true">
      {children}
    </span>
  );
}

function SearchIcon() {
  return (
    <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
      <circle cx="7" cy="7" r="4.25" fill="none" stroke="currentColor" strokeWidth="1.4" />
      <path d="m10.25 10.25 3 3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

function RefreshIcon({ spinning }: { readonly spinning: boolean }) {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" className={spinning ? "spin" : undefined}>
      <path
        d="M13 8a5 5 0 1 1-1.46-3.54M13 2.75v2.5h-2.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
