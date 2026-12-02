import {
  flexRender,
  tableFeatures,
  useTable,
  type ColumnDef,
  type Row,
} from "@tanstack/react-table";
import { createContext, use } from "react";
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
  type TaskViewProps,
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

/**
 * The table's features: none beyond the core (rows, headers, cells). Sorting,
 * filtering and pagination are the server's (`listTasks`), so the table ships
 * no code for them.
 */
const features = tableFeatures({});
type Features = typeof features;

const columns: ColumnDef<Features, Task>[] = [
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
  height: "11",
  borderBottomWidth: "thin",
  fontSize: "sm",
  _hover: { bg: "muted/40" },
  _busy: { opacity: "dim" },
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
  index,
  busy,
  track,
}: {
  readonly row: Row<Features, Task>;
  readonly index: number;
  readonly busy: ReadonlySet<string>;
  readonly track: Track;
}) {
  const actions = useTaskActions(row.original, busy, track);
  return (
    <RowActions value={actions}>
      <div
        className={cx(grid, bodyRow)}
        data-row
        role="row"
        aria-rowindex={index}
        aria-busy={actions.pending || undefined}
        data-testid={`table-task-${row.original.id}`}
      >
        {row.getAllCells().map((cell) => (
          <div key={cell.id} role="cell" data-col={cell.column.id}>
            {flexRender(cell.column.columnDef.cell, cell.getContext())}
          </div>
        ))}
      </div>
    </RowActions>
  );
}

/**
 * TanStack Table for the row model. Pagination is server-side: the table
 * only sees one page, at most `TaskFilter`'s
 * `pageSize` maximum (100) rows, so it renders every row, on the server too
 * (docs/adr/0008-table-full-ssr.md). Rows carry the same actions as the list
 * (`useTaskActions`).
 */
export function TaskTable({ page: { tasks, total, page, pageSize }, busy, track }: TaskViewProps) {
  const table = useTable({
    features,
    data: [...tasks],
    columns,
    getRowId: (task) => task.id,
  });
  const rows = table.getRowModel().rows;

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
        tabIndex={0}
        aria-label="Scrollable task table"
      >
        <div role="rowgroup">
          {rows.map((row, offset) => (
            <TableRow
              key={row.id}
              row={row}
              index={(page - 1) * pageSize + offset + 2}
              busy={busy}
              track={track}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
