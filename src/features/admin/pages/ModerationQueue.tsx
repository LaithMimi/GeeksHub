/**
 * ModerationQueue Page
 * 
 * The primary work surface for admins to review file requests.
 * Features:
 * - Status tabs (Pending, Approved, Rejected)
 * - DataTable with row selection
 * - Server-side paging, search and submission-time order
 * - Bulk action bar
 * - Request detail sheet on row click
 */

import * as React from "react";
import { toast } from "sonner";
import { useTranslation } from "react-i18next";
import { safeFormat, useDateLocale } from "@/i18n/dateLocale";
import type { ColumnDef } from "@tanstack/react-table";
import { MoreHorizontal, Eye, CheckCircle2, XCircle, ArrowUpDown } from "lucide-react";
import { DataTable, createSelectColumn } from "@/components/ui/data-table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Skeleton } from "@/components/ui/skeleton";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { BulkActionBar } from "@/features/admin/components/BulkActionBar";
import { RejectDialog } from "@/features/admin/components/RejectDialog";
import { RequestDetailSheet } from "@/features/admin/components/RequestDetailSheet";
import { useRequestsPage, useApproveRequest, useRejectRequest, useRenameRequest, useBulkApprove, useBulkReject, useRequestStats } from "@/features/files/hooks/useRequests";
import type { FileRequest, FileStatus, RejectReason } from "@/types/domain";
import { useLocalizedName } from "@/i18n/catalogName";
import { useDebounce } from "@/shared/hooks/useDebounce";

const QUEUE_PAGE_SIZE = 25;
/** Stable fallback: a new [] each render would look like new rows to DataTable. */
const NO_ROWS: FileRequest[] = [];

export default function ModerationQueue() {
    const { t } = useTranslation();
    const { pick } = useLocalizedName();
    const dateLocale = useDateLocale();
    // State
    const [statusFilter, setStatusFilter] = React.useState<FileStatus>("pending");
    const [searchQuery, setSearchQuery] = React.useState("");
    const debouncedSearch = useDebounce(searchQuery.trim(), 300);
    // undefined = server default (pending oldest first, history newest first)
    const [order, setOrder] = React.useState<"asc" | "desc" | undefined>(undefined);
    // The page belongs to one tab/search/order. Storing it with that key means
    // a filter change reads as page 0 in the same render: no effect-based
    // reset, so no stale page request and no late update can override it.
    // The reset is also persisted (React's adjust-state-during-render pattern),
    // otherwise returning to an earlier filter would match its old key and
    // reopen its old page.
    const filterKey = `${statusFilter}|${debouncedSearch}|${order ?? ""}`;
    const [pageState, setPageState] = React.useState({ key: filterKey, index: 0 });
    if (pageState.key !== filterKey) {
        setPageState({ key: filterKey, index: 0 });
    }
    const pageIndex = pageState.key === filterKey ? pageState.index : 0;
    const setPageIndex = React.useCallback(
        (index: number) => setPageState({ key: filterKey, index }),
        [filterKey],
    );
    const [selectedRows, setSelectedRows] = React.useState<FileRequest[]>([]);
    const [selectedRequest, setSelectedRequest] = React.useState<FileRequest | null>(null);
    const [detailSheetOpen, setDetailSheetOpen] = React.useState(false);
    const [bulkRejectOpen, setBulkRejectOpen] = React.useState(false);
    const [cooldownSeconds, setCooldownSeconds] = React.useState(0);
    const isCoolingDown = cooldownSeconds > 0;

    React.useEffect(() => {
        if (cooldownSeconds <= 0) return;
        const id = setTimeout(() => setCooldownSeconds(s => s - 1), 1000);
        return () => clearTimeout(id);
    }, [cooldownSeconds]);

    // Queries & Mutations
    const { data: page, isLoading, isPlaceholderData } = useRequestsPage({
        status: statusFilter,
        page: pageIndex + 1,
        limit: QUEUE_PAGE_SIZE,
        search: debouncedSearch || undefined,
        order,
    });
    const rows = page?.data ?? NO_ROWS;
    const total = page?.total ?? 0;
    const pageCount = Math.max(1, Math.ceil(total / QUEUE_PAGE_SIZE));
    const { data: stats } = useRequestStats();
    const approveMutation = useApproveRequest();
    const rejectMutation = useRejectRequest();
    const renameMutation = useRenameRequest();
    const bulkApproveMutation = useBulkApprove();
    const bulkRejectMutation = useBulkReject();

    // Approving the last rows of the last page leaves it empty: step back to
    // the new last page instead of showing "no results". Only for the page
    // actually requested: a placeholder (the previous query's rows) or a late
    // response for another page must not move us.
    React.useEffect(() => {
        if (!page || isPlaceholderData || page.page !== pageIndex + 1) return;
        if (page.data.length === 0 && pageIndex > 0) {
            setPageIndex(Math.max(0, Math.ceil(page.total / QUEUE_PAGE_SIZE) - 1));
        }
    }, [page, pageIndex, isPlaceholderData, setPageIndex]);

    // The table drops its selection when the rows change; keep ours in step.
    React.useEffect(() => {
        setSelectedRows((prev) => (prev.length ? [] : prev));
    }, [pageIndex, filterKey]);

    const effectiveOrder = order ?? (statusFilter === "pending" ? "asc" : "desc");

    // Handlers
    const handleRowClick = (request: FileRequest) => {
        setSelectedRequest(request);
        setDetailSheetOpen(true);
    };

    const handleApprove = (requestId: string) => {
        approveMutation.mutate({ requestId }, {
            onSuccess: () => {
                setDetailSheetOpen(false);
            }
        });
    };

    const handleReject = (requestId: string, reason: RejectReason, note?: string) => {
        rejectMutation.mutate({ requestId, reason, note }, {
            onSuccess: () => {
                setDetailSheetOpen(false);
            }
        });
    };

    const handleRename = (requestId: string, title: string) => {
        renameMutation.mutate({ requestId, title }, {
            onSuccess: () => {
                // Keep the open detail sheet in sync — selectedRequest is a local
                // snapshot, separate from the invalidated query cache.
                setSelectedRequest(prev =>
                    prev && prev.id === requestId ? { ...prev, title } : prev
                );
            },
        });
    };

    const handleBulkApprove = () => {
        const ids = selectedRows.map(r => r.id);
        if (ids.length > 10) {
            toast.error(t("queue.batchLimit", { max: 10, count: ids.length, seconds: 60 }));
            return;
        }
        bulkApproveMutation.mutate(ids, {
            onSuccess: () => {
                setSelectedRows([]);
                setCooldownSeconds(60);
            }
        });
    };

    const handleBulkReject = (reason: RejectReason) => {
        const ids = selectedRows.map(r => r.id);
        if (ids.length > 10) {
            toast.error(t("queue.batchLimit", { max: 10, count: ids.length, seconds: 60 }));
            return;
        }
        bulkRejectMutation.mutate({ requestIds: ids, reason }, {
            onSuccess: () => {
                setSelectedRows([]);
                setBulkRejectOpen(false);
                setCooldownSeconds(60);
            }
        });
    };

    const handleQuickApprove = (e: React.MouseEvent, request: FileRequest) => {
        e.stopPropagation();
        approveMutation.mutate({ requestId: request.id });
    };



    // Table columns
    const columns: ColumnDef<FileRequest>[] = [
        createSelectColumn<FileRequest>(),
        {
            accessorKey: "status",
            header: t("queue.cols.status"),
            cell: ({ row }) => {
                const status = row.getValue("status") as FileStatus;
                const variants = {
                    pending: "bg-amber-500/15 text-amber-400 border-amber-500/30",
                    approved: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30",
                    rejected: "bg-red-500/15 text-red-400 border-red-500/30",
                };
                return (
                    <Badge variant="outline" className={variants[status]}>
                        {t(`uploads.status.${status}`)}
                    </Badge>
                );
            },
        },
        {
            accessorKey: "courseId",
            header: t("courses.filters.course"),
            enableSorting: false,
            cell: ({ row }) => (
                <span className="font-medium" dir="auto">
                    {row.original.courseName
                        ? pick(row.original.courseName, row.original.courseNameHe, row.original.courseNameAr)
                        : row.getValue("courseId")}
                </span>
            ),
        },
        {
            accessorKey: "lecturerName",
            header: t("courses.filters.lecturer"),
            cell: ({ row }) => (
                <span dir="auto">
                    {pick(row.original.lecturerName, row.original.lecturerNameHe, row.original.lecturerNameAr)}
                </span>
            ),
        },
        {
            accessorKey: "type",
            header: t("courses.filters.type"),
            cell: ({ row }) => <Badge variant="secondary">{row.getValue("type")}</Badge>,
        },
        {
            accessorKey: "title",
            header: t("directory.files.fileTitle"),
            cell: ({ row }) => (
                <span className="max-w-[200px] truncate block" title={row.getValue("title")}>
                    {row.getValue("title")}
                </span>
            ),
        },
        {
            accessorKey: "uploaderName",
            header: t("requestSheet.submittedBy"),
            cell: ({ row }) => row.getValue("uploaderName") || row.original.userId,
        },
        {
            accessorKey: "createdAt",
            enableSorting: false,
            header: () => (
                <Button
                    variant="ghost"
                    onClick={() => setOrder(effectiveOrder === "asc" ? "desc" : "asc")}
                    className="gap-1 -ms-3"
                    aria-label={t(effectiveOrder === "asc" ? "queue.sortedOldestFirst" : "queue.sortedNewestFirst")}
                >
                    {t("requestSheet.submitted")}
                    <ArrowUpDown className="h-3 w-3" />
                </Button>
            ),
            cell: ({ row }) => safeFormat(row.getValue("createdAt") as string, "PPp", dateLocale),
        },
        {
            id: "actions",
            header: t("queue.cols.actions"),
            cell: ({ row }) => {
                const request = row.original;
                const isPending = request.status === "pending";

                return (
                    <DropdownMenu>
                        <DropdownMenuTrigger asChild onClick={(e) => e.stopPropagation()}>
                            <Button variant="ghost" className="h-8 w-8 p-0">
                                <span className="sr-only">{t("queue.openMenu")}</span>
                                <MoreHorizontal className="h-4 w-4" />
                            </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                            <DropdownMenuLabel>{t("queue.cols.actions")}</DropdownMenuLabel>
                            <DropdownMenuItem onClick={(e) => { e.stopPropagation(); handleRowClick(request); }}>
                                <Eye className="h-4 w-4 me-2" />
                                {t("queue.viewDetails")}
                            </DropdownMenuItem>
                            {isPending && (
                                <>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuItem
                                        onClick={(e) => handleQuickApprove(e, request)}
                                        className="text-green-600"
                                    >
                                        <CheckCircle2 className="h-4 w-4 me-2" />
                                        {t("requestSheet.approve")}
                                    </DropdownMenuItem>
                                    <DropdownMenuItem
                                        onClick={(e) => { e.stopPropagation(); handleRowClick(request); }}
                                        className="text-red-600"
                                    >
                                        <XCircle className="h-4 w-4 me-2" />
                                        {t("queue.rejectEllipsis")}
                                    </DropdownMenuItem>
                                </>
                            )}
                        </DropdownMenuContent>
                    </DropdownMenu>
                );
            },
        },
    ];

    return (
        <div className="space-y-6">
            {/* Header */}
            <div>
                <h1 className="text-2xl font-display font-bold tracking-tight text-foreground">{t("queue.title")}</h1>
                <p className="text-foreground/60">
                    {t("queue.subtitle")}
                </p>
            </div>

            {/* Status Tabs */}
            <Tabs value={statusFilter} onValueChange={(v) => setStatusFilter(v as FileStatus)}>
                <div className="flex items-center justify-between flex-wrap gap-4">
                    <TabsList>
                        <TabsTrigger value="pending" className="gap-2">
                            {t("uploads.status.pending")}
                            {stats?.pending ? (
                                <Badge variant="secondary" className="ms-1 h-5 px-1.5">
                                    {stats.pending}
                                </Badge>
                            ) : null}
                        </TabsTrigger>
                        <TabsTrigger value="approved">{t("uploads.status.approved")}</TabsTrigger>
                        <TabsTrigger value="rejected">{t("uploads.status.rejected")}</TabsTrigger>
                    </TabsList>

                    {/* Search */}
                    <Input
                        placeholder={t("queue.search")}
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        className="max-w-sm"
                    />
                </div>
            </Tabs>

            {/* Table */}
            {isLoading ? (
                <div className="space-y-4">
                    <Skeleton className="h-10 w-full" />
                    <Skeleton className="h-10 w-full" />
                    <Skeleton className="h-10 w-full" />
                    <Skeleton className="h-10 w-full" />
                </div>
            ) : (
                <DataTable
                    columns={columns}
                    data={rows}
                    onRowClick={handleRowClick}
                    onSelectionChange={setSelectedRows}
                    getRowId={(r) => r.id}
                    pageSize={QUEUE_PAGE_SIZE}
                    serverPagination={{ pageIndex, pageCount, onPageChange: setPageIndex }}
                />
            )}

            {/* Bulk Action Bar */}
            <BulkActionBar
                selectedCount={selectedRows.length}
                onApprove={handleBulkApprove}
                onReject={() => setBulkRejectOpen(true)}
                onClear={() => setSelectedRows([])}
                isApproving={bulkApproveMutation.isPending}
                isRejecting={bulkRejectMutation.isPending}
                isCoolingDown={isCoolingDown}
                cooldownSeconds={cooldownSeconds}
            />

            {/* Request Detail Sheet */}
            <RequestDetailSheet
                request={selectedRequest}
                open={detailSheetOpen}
                onOpenChange={setDetailSheetOpen}
                onApprove={handleApprove}
                onReject={handleReject}
                onRename={handleRename}
                isApproving={approveMutation.isPending}
                isRejecting={rejectMutation.isPending}
                isRenaming={renameMutation.isPending}
            />

            {/* Bulk Reject Dialog */}
            <RejectDialog
                open={bulkRejectOpen}
                onOpenChange={setBulkRejectOpen}
                onConfirm={handleBulkReject}
                title={t("queue.bulkReject")}
                isBulk
                selectedCount={selectedRows.length}
                isPending={bulkRejectMutation.isPending}
            />
        </div>
    );
}
