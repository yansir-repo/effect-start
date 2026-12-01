import { useAtomSet } from "@effect/atom-react";
import { Link, useNavigate } from "@tanstack/react-router";
import { Effect, Option, Schema } from "effect";
import { Atom } from "effect/reactivity";
import { ChevronLeftIcon, ChevronRightIcon, RefreshCwIcon, SearchIcon } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { css, cx } from "styled-system/css";
import { toggle } from "styled-system/recipes";
import {
  resolveQuery,
  SearchText,
  type TaskFilter,
  type TaskPage,
  type TaskStatus,
} from "../shared/tasks.ts";

type To = "/" | "/table";

const spinning = css({ animation: "spin" });

const STATUSES: ReadonlyArray<readonly [TaskStatus | undefined, string]> = [
  [undefined, "All"],
  ["open", "Open"],
  ["done", "Done"],
];

/**
 * The search commit, debounced as an event: a call replaces the pending one
 * (`Atom.fn` interrupts its previous run) and `Atom.Reset` cancels it.
 */
const searchCommit = Atom.fn((commit: Effect.Effect<void>) =>
  Effect.andThen(Effect.sleep("300 millis"), commit),
);

const decodeSearch = Schema.decodeOption(SearchText);

/**
 * URL is the filter state. Typing schedules a debounced navigation; a URL
 * change (Back/Forward, a link, the commit itself) only sets the text and
 * cancels a pending commit, so nothing navigates in reaction to the URL.
 * Status and page changes are plain links (styled as toggles) so back/forward,
 * new-tab and sharing work.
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
  const current = resolveQuery(filter).q;
  const [text, setText] = useState(current);
  const schedule = useAtomSet(searchCommit);
  const navigate = useNavigate();

  useEffect(() => {
    // The text keeps what the user typed (e.g. a trailing space) while it
    // decodes to the URL's q; otherwise the URL wins.
    schedule(Atom.Reset);
    setText((shown) => (Option.contains(decodeSearch(shown), current) ? shown : current));
  }, [current, schedule]);

  const edit = (value: string) => {
    setText(value);
    const next = Option.filter(decodeSearch(value), (q) => q !== current);
    schedule(
      Option.match(next, {
        onNone: () => Atom.Reset,
        onSome: (q) =>
          Effect.sync(() => {
            // Only q and page change; status/pageSize are read when it fires.
            void navigate({
              to,
              search: (prev) => ({ ...prev, q: q === "" ? undefined : q, page: 1 }),
            });
          }),
      }),
    );
  };

  return (
    <div
      className={css({
        display: "flex",
        alignItems: "center",
        gap: "2",
        borderBottomWidth: "thin",
        p: "2",
        smDown: { flexWrap: "wrap" },
      })}
      data-testid="filters"
    >
      <label
        className={css({
          position: "relative",
          minWidth: "0",
          flex: "1",
          smDown: { flexBasis: "full" },
        })}
      >
        <SearchIcon
          className={css({
            pointerEvents: "none",
            position: "absolute",
            top: "1/2",
            left: "2.5",
            width: "4",
            height: "4",
            transform: "translateY(-50%)",
            color: "muted.foreground",
          })}
          aria-hidden="true"
        />
        <span className={css({ srOnly: true })}>Search tasks</span>
        <Input
          type="search"
          data-testid="search"
          value={text}
          placeholder="Search tasks"
          variant="filled"
          className={css({ pl: "8" })}
          onChange={(event) => edit(event.currentTarget.value)}
        />
      </label>
      <div
        className={css({ display: "inline-flex", borderRadius: "lg", bg: "muted", p: "0.5" })}
        role="group"
        aria-label="Status"
      >
        {STATUSES.map(([status, label]) => {
          const active = filter.status === status;
          return (
            <Link
              key={label}
              to={to}
              search={{ ...filter, status, page: 1 }}
              data-testid={`status-${status ?? "all"}`}
              aria-current={active ? "page" : undefined}
              className={toggle({ variant: "segment" })}
            >
              {label}
            </Link>
          );
        })}
      </div>
      <Button
        variant="ghost"
        size="iconSm"
        data-testid="refresh"
        aria-label="Refresh"
        title="Refresh"
        disabled={refreshing}
        aria-busy={refreshing}
        onClick={onRefresh}
      >
        <RefreshCwIcon className={cx(refreshing && spinning)} />
      </Button>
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
    <nav
      className={css({
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: "4",
        borderTopWidth: "thin",
        bg: "muted/50",
        py: "1.5",
        pr: "2",
        pl: "4",
        fontSize: "xs",
        color: "muted.foreground",
        fontVariantNumeric: "tabular-nums",
      })}
      aria-label="Pagination"
    >
      <span data-testid="page-info" aria-live="polite">
        Page {page.page} of {pages}
        <span className={css({ smDown: { display: "none" } })}>
          {" · "}
          {first}–{last} of {page.total}
        </span>
      </span>
      <div className={css({ display: "flex", gap: "1" })}>
        <PageLink
          to={to}
          search={{ ...filter, page: page.page - 1 }}
          enabled={page.page > 1}
          testId="prev-page"
        >
          <ChevronLeftIcon /> Previous
        </PageLink>
        <PageLink
          to={to}
          search={{ ...filter, page: page.page + 1 }}
          enabled={page.page < pages}
          testId="next-page"
        >
          Next <ChevronRightIcon />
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
  readonly children: ReactNode;
}) {
  return enabled ? (
    <Button asChild variant="ghost" size="sm">
      <Link to={to} search={search} data-testid={testId}>
        {children}
      </Link>
    </Button>
  ) : (
    <Button variant="ghost" size="sm" disabled>
      {children}
    </Button>
  );
}
