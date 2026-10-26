import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
  type Row,
} from "@tanstack/react-table";
import { useVirtualizer } from "@tanstack/react-virtual";
import { createContext, use, useRef } from "react";
import { Badge } from "@/components/ui/badge";
import { css, cx } from "styled-system/css";
import type { Task } from "../shared/tasks.ts";
import { formatDue } from "./format.ts";
import { PriorityLabel, TaskTitle } from "./TaskParts.tsx";
import {
  TaskCheckbox,
  TaskRowActions,
  useTaskActions,
  type TaskActions,
  type Track,
} from "./TaskActions.tsx";

/** The row's actions, computed once per row and read by its action cells. */
const RowActions = createContext<TaskActions | undefined>(undefined);

function DoneCell({ task }: { readonly task: Task }) {
  const actions = use(RowActions);
  return actions === undefined ? null : <TaskCheckbox task={task} actions={actions} />;
}

function ActionsCell({ task }: { readonly task: Task }) {
  const actions = use(RowActions);
  return actions === undefined ? null : <TaskRowActions task={task} actions={actions} />;
}

const columns: ColumnDef<Task>[] = [
  {
    id: "done",
    header: () => <span className={css({ srOnly: true })}>Done</span>,
    cell: ({ row }) => <DoneCell task={row.original} />,
  },
  {
    accessorKey: "title",
    header: "Task",
    cell: ({ row }) => (
      <TaskTitle task={row.original} className={css({ display: "block", truncate: true })} />
    ),
  },
  {
    accessorKey: "due",
    header: "Due",
    cell: ({ row }) => formatDue(row.original.due),
  },
  {
    accessorKey: "priority",
    header: "Priority",
    cell: ({ row }) => <PriorityLabel priority={row.original.priority} />,
  },
  {
    id: "status",
    header: "Status",
    cell: ({ row }) =>
      row.original.locked ? (
        <Badge variant="secondary">Locked</Badge>
      ) : (
        <Badge variant="outline">{row.original.done ? "Done" : "Open"}</Badge>
      ),
  },
  {
    id: "actions",
    header: () => <span className={css({ srOnly: true })}>Actions</span>,
    cell: ({ row }) => <ActionsCell task={row.original} />,
  },
];

/** Header and body rows share the column grid; narrow screens drop due and status. */
const grid = css({
  display: "grid",
  gridTemplateColumns:
    "2rem minmax(0, 2.4fr) minmax(0, 1fr) minmax(0, 0.9fr) minmax(0, 0.8fr) 4.5rem",
  alignItems: "center",
  gap: "3",
  px: "3",
  smDown: {
    gridTemplateColumns: "2rem minmax(0, 1fr) minmax(0, 0.9fr) 4.5rem",
    "& > :is([data-col=due], [data-col=status])": { display: "none" },
  },
});

const bodyRow = css({
  position: "absolute",
  top: "0",
  left: "0",
  height: "11",
  width: "full",
  borderBottomWidth: "thin",
  fontSize: "sm",
  _hover: { bg: "muted/40" },
});

const headerRow = css({
  height: "10",
  borderBottomWidth: "thin",
  fontSize: "xs",
  fontWeight: "semibold",
  letterSpacing: "wide",
  color: "muted.foreground",
  textTransform: "uppercase",
});

function TableRow({
  row,
  start,
  index,
  confirmed,
  track,
}: {
  readonly row: Row<Task>;
  readonly start: number;
  readonly index: number;
  readonly confirmed: Task | undefined;
  readonly track: Track;
}) {
  const actions = useTaskActions(row.original, confirmed, track);
  return (
    <RowActions value={actions}>
      <div
        className={cx(grid, bodyRow)}
        data-row
        role="row"
        aria-rowindex={index}
        data-testid={`table-task-${row.original.id}`}
        style={{ transform: `translateY(${start}px)` }}
      >
        {row.getVisibleCells().map((cell) => (
          <div key={cell.id} role="cell" data-col={cell.column.id}>
            {flexRender(cell.column.columnDef.cell, cell.getContext())}
          </div>
        ))}
      </div>
    </RowActions>
  );
}

/**
 * TanStack Table for the row model and TanStack Virtual for the viewport.
 * Pagination is server-side (`manualPagination`): the table only sees one page.
 * Rows carry the same actions as the list (`useTaskActions`).
 */
export function TaskTable({
  tasks,
  total,
  page,
  pageSize,
  confirmed,
  track,
}: {
  readonly tasks: ReadonlyArray<Task>;
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
  readonly confirmed: ReadonlyMap<string, Task>;
  readonly track: Track;
}) {
  const table = useReactTable({
    data: [...tasks],
    columns,
    getRowId: (task) => task.id,
    getCoreRowModel: getCoreRowModel(),
    manualPagination: true,
    pageCount: Math.max(1, Math.ceil(total / pageSize)),
    state: { pagination: { pageIndex: page - 1, pageSize } },
  });
  const rows = table.getRowModel().rows;
  const scrollRef = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 44,
    overscan: 8,
  });

  return (
    <div
      data-testid="task-table"
      role="table"
      aria-label="Tasks"
      aria-rowcount={total + 1}
      aria-colcount={columns.length}
    >
      <div role="rowgroup">
        <div className={cx(grid, headerRow)} role="row" aria-rowindex={1}>
          {table.getHeaderGroups()[0]?.headers.map((header) => (
            <div key={header.id} role="columnheader" data-col={header.column.id}>
              {header.isPlaceholder
                ? null
                : flexRender(header.column.columnDef.header, header.getContext())}
            </div>
          ))}
        </div>
      </div>
      <div
        className={css({ maxHeight: "tableBody", overflow: "auto" })}
        ref={scrollRef}
        tabIndex={0}
        aria-label="Scrollable task table"
      >
        <div
          className={css({ position: "relative" })}
          role="rowgroup"
          style={{ height: `${virtualizer.getTotalSize()}px` }}
        >
          {virtualizer.getVirtualItems().map((virtualRow) => {
            const row = rows[virtualRow.index];
            return row === undefined ? null : (
              <TableRow
                key={row.id}
                row={row}
                start={virtualRow.start}
                index={(page - 1) * pageSize + virtualRow.index + 2}
                confirmed={confirmed.get(row.id)}
                track={track}
              />
            );
          })}
        </div>
      </div>
    </div>
  );
}
