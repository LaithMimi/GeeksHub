/**
 * DataTable Component
 * 
 * A reusable table component built on TanStack Table with:
 * - Row selection (page-only by default)
 * - Sorting
 * - Pagination: client-side by default, or server-side via `serverPagination`
 * - Integration with bulk action bar
 */

import * as React from "react";
import { useTranslation } from "react-i18next";
import i18n from "@/i18n";
import type {
    ColumnDef,
    ColumnFiltersState,
    SortingState,
    VisibilityState,
} from "@tanstack/react-table";
import {
    flexRender,
    getCoreRowModel,
    getFilteredRowModel,
    getPaginationRowModel,
    getSortedRowModel,
    useReactTable,
} from "@tanstack/react-table";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from "@/components/ui/table";
import { ChevronLeft, ChevronRight } from "lucide-react";

interface DataTableProps<TData, TValue> {
    columns: ColumnDef<TData, TValue>[];
    data: TData[];
    onRowClick?: (row: TData) => void;
    onSelectionChange?: (selectedRows: TData[]) => void;
    pageSize?: number;
    /** Stable row id (e.g. the entity id). Recommended with serverPagination so
     *  selection never maps onto a different row after a page change. */
    getRowId?: (row: TData) => string;
    /**
     * Server-side paging: `data` is already the current page. The table shows
     * these controls instead of slicing `data`, and clears its selection
     * whenever `data` changes (a new page, search or refetch).
     */
    serverPagination?: {
        pageIndex: number;   // 0-based
        pageCount: number;
        onPageChange: (pageIndex: number) => void;
    };
}

// Helper to create a selection column
export function createSelectColumn<TData>(): ColumnDef<TData> {
    return {
        id: "select",
        header: ({ table }) => (
            <Checkbox
                checked={
                    table.getIsAllPageRowsSelected() ||
                    (table.getIsSomePageRowsSelected() && "indeterminate")
                }
                onCheckedChange={(value) => table.toggleAllPageRowsSelected(!!value)}
                aria-label={i18n.t("dataTable.selectAll")}
            />
        ),
        cell: ({ row }) => (
            <Checkbox
                checked={row.getIsSelected()}
                onCheckedChange={(value) => row.toggleSelected(!!value)}
                aria-label={i18n.t("dataTable.selectRow")}
                onClick={(e) => e.stopPropagation()}
            />
        ),
        enableSorting: false,
        enableHiding: false,
    };
}

export function DataTable<TData, TValue>({
    columns,
    data,
    onRowClick,
    onSelectionChange,
    pageSize = 10,
    getRowId,
    serverPagination,
}: DataTableProps<TData, TValue>) {
    const { t } = useTranslation();
    const [sorting, setSorting] = React.useState<SortingState>([]);
    const [columnFilters, setColumnFilters] = React.useState<ColumnFiltersState>([]);
    const [columnVisibility, setColumnVisibility] = React.useState<VisibilityState>({});
    const [rowSelection, setRowSelection] = React.useState({});

    const table = useReactTable({
        data,
        columns,
        onSortingChange: setSorting,
        onColumnFiltersChange: setColumnFilters,
        getCoreRowModel: getCoreRowModel(),
        getPaginationRowModel: getPaginationRowModel(),
        getSortedRowModel: getSortedRowModel(),
        getFilteredRowModel: getFilteredRowModel(),
        onColumnVisibilityChange: setColumnVisibility,
        onRowSelectionChange: setRowSelection,
        getRowId: getRowId ? (row) => getRowId(row) : undefined,
        manualPagination: !!serverPagination,
        pageCount: serverPagination?.pageCount,
        initialState: {
            pagination: {
                pageSize,
            },
        },
        state: {
            sorting,
            columnFilters,
            columnVisibility,
            rowSelection,
            ...(serverPagination && {
                pagination: { pageIndex: serverPagination.pageIndex, pageSize },
            }),
        },
    });

    // In server mode every `data` change is a different set of rows, so a kept
    // selection could point at rows the admin never saw.
    const isServerPaged = !!serverPagination;
    React.useEffect(() => {
        // Keep the same object when nothing is selected: a fresh {} would
        // re-run the selection notifier, and a parent that re-renders with a
        // new (even empty) data array would loop.
        if (isServerPaged) setRowSelection((prev) => (Object.keys(prev).length ? {} : prev));
    }, [data, isServerPaged]);

    const pageIndex = serverPagination ? serverPagination.pageIndex : table.getState().pagination.pageIndex;
    const pageCount = Math.max(1, serverPagination ? serverPagination.pageCount : table.getPageCount());
    const canPrevious = pageIndex > 0;
    const canNext = pageIndex < pageCount - 1;
    const goTo = (index: number) =>
        serverPagination ? serverPagination.onPageChange(index) : table.setPageIndex(index);

    // Notify parent of selection changes
    React.useEffect(() => {
        if (onSelectionChange) {
            const selectedRows = table.getFilteredSelectedRowModel().rows.map((row) => row.original);
            onSelectionChange(selectedRows);
        }
    }, [rowSelection, onSelectionChange, table]);

    const selectedCount = table.getFilteredSelectedRowModel().rows.length;

    return (
        <div className="space-y-4">
            {/* Selection info */}
            {selectedCount > 0 && (
                <div className="text-sm text-foreground/60">
                    {t("dataTable.selected", { count: selectedCount, total: table.getFilteredRowModel().rows.length })}
                </div>
            )}

            {/* Table */}
            <div className="rounded-md border border-border bg-card">
                <Table>
                    <TableHeader>
                        {table.getHeaderGroups().map((headerGroup) => (
                            <TableRow key={headerGroup.id}>
                                {headerGroup.headers.map((header) => (
                                    <TableHead key={header.id}>
                                        {header.isPlaceholder
                                            ? null
                                            : flexRender(
                                                header.column.columnDef.header,
                                                header.getContext()
                                            )}
                                    </TableHead>
                                ))}
                            </TableRow>
                        ))}
                    </TableHeader>
                    <TableBody>
                        {table.getRowModel().rows?.length ? (
                            table.getRowModel().rows.map((row) => (
                                <TableRow
                                    key={row.id}
                                    data-state={row.getIsSelected() && "selected"}
                                    onClick={() => onRowClick?.(row.original)}
                                    className={onRowClick ? "cursor-pointer hover:bg-foreground/5" : ""}
                                >
                                    {row.getVisibleCells().map((cell) => (
                                        <TableCell key={cell.id}>
                                            {flexRender(
                                                cell.column.columnDef.cell,
                                                cell.getContext()
                                            )}
                                        </TableCell>
                                    ))}
                                </TableRow>
                            ))
                        ) : (
                            <TableRow>
                                <TableCell
                                    colSpan={columns.length}
                                    className="h-24 text-center"
                                >
                                    {t("dataTable.noResults")}
                                </TableCell>
                            </TableRow>
                        )}
                    </TableBody>
                </Table>
            </div>

            {/* Pagination */}
            <div className="flex items-center justify-between px-2">
                <div className="text-sm text-foreground/60">
                    {t("dataTable.page", { page: pageIndex + 1, pages: pageCount })}
                </div>
                <div className="flex items-center gap-2">
                    <Button
                        variant="outline"
                        size="sm"
                        onClick={() => goTo(pageIndex - 1)}
                        disabled={!canPrevious}
                    >
                        <ChevronLeft className="h-4 w-4 rtl:rotate-180" />
                        {t("dataTable.previous")}
                    </Button>
                    <Button
                        variant="outline"
                        size="sm"
                        onClick={() => goTo(pageIndex + 1)}
                        disabled={!canNext}
                    >
                        {t("dataTable.next")}
                        <ChevronRight className="h-4 w-4 rtl:rotate-180" />
                    </Button>
                </div>
            </div>
        </div>
    );
}
