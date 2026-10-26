import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
} from "@tanstack/react-table";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useRef } from "react";
import type { Task } from "../shared/tasks.ts";
import { formatDue, priorityLabel } from "./format.ts";

const columns: ColumnDef<Task>[] = [
  {
    accessorKey: "title",
    header: "Task",
    cell: ({ row }) => <span className="table-title">{row.original.title}</span>,
  },
  {
    accessorKey: "due",
    header: "Due",
    cell: ({ row }) => formatDue(row.original.due),
  },
  {
    accessorKey: "priority",
    header: "Priority",
    cell: ({ row }) => (
      <span className={`priority priority-${row.original.priority}`}>
        {priorityLabel[row.original.priority]}
      </span>
    ),
  },
  {
    id: "status",
    header: "Status",
    cell: ({ row }) => {
      const status = row.original.done ? "Done" : row.original.locked ? "Locked" : "Open";
      return <span className={`tag tag-${status.toLowerCase()}`}>{status}</span>;
    },
  },
];

/**
 * TanStack Table for the row model and TanStack Virtual for the viewport.
 * Pagination is server-side (`manualPagination`): the table only sees one page.
 */
export function TaskTable({
  tasks,
  total,
  page,
  pageSize,
}: {
  readonly tasks: ReadonlyArray<Task>;
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
}) {
  const table = useReactTable({
    data: [...tasks],
    columns,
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
      className="table"
      data-testid="task-table"
      role="table"
      aria-label="Tasks"
      aria-rowcount={total + 1}
      aria-colcount={columns.length}
    >
      <div role="rowgroup">
        <div className="table-head" role="row" aria-rowindex={1}>
          {table.getHeaderGroups()[0]?.headers.map((header) => (
            <div key={header.id} role="columnheader">
              {header.isPlaceholder
                ? null
                : flexRender(header.column.columnDef.header, header.getContext())}
            </div>
          ))}
        </div>
      </div>
      <div
        className="table-scroll"
        ref={scrollRef}
        tabIndex={0}
        aria-label="Scrollable task table"
      >
        <div
          className="table-body"
          role="rowgroup"
          style={{ height: `${virtualizer.getTotalSize()}px` }}
        >
          {virtualizer.getVirtualItems().map((virtualRow) => {
            const row = rows[virtualRow.index];
            if (row === undefined) return null;
            return (
              <div
                key={row.id}
                className="table-row"
                role="row"
                aria-rowindex={(page - 1) * pageSize + virtualRow.index + 2}
                data-testid={`table-task-${row.original.id}`}
                style={{ transform: `translateY(${virtualRow.start}px)` }}
              >
                {row.getVisibleCells().map((cell) => (
                  <div key={cell.id} role="cell">
                    {flexRender(cell.column.columnDef.cell, cell.getContext())}
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
