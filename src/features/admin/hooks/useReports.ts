import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/queryKeys";
import {
    countOpenReports, dismissReport, listReports, resolveReport, REPORTS_PAGE_SIZE,
    type ReportDecision, type ReportFilter,
} from "@/features/admin/api/reportsService";

/** Paged: a full page means there may be more, so offer the next one. */
export const useReports = (status: ReportFilter) => useInfiniteQuery({
    queryKey: queryKeys.reports.list(status),
    queryFn: ({ pageParam }) => listReports(status, pageParam),
    initialPageParam: 0,
    getNextPageParam: (lastPage, allPages) =>
        lastPage.length === REPORTS_PAGE_SIZE
            ? allPages.reduce((n, page) => n + page.length, 0)
            : undefined,
    select: (data) => data.pages.flat(),
});

export const useOpenReportCount = () => useQuery({
    queryKey: queryKeys.reports.count(),
    queryFn: countOpenReports,
    select: (d) => d.open,
});

interface CloseResult {
    status: "resolved" | "dismissed";
    deletedFile?: boolean;
    /** reports closed: more than one when deleting a file with several open reports */
    closed: number;
}

/** Close a report. Deleting the file also changes the file lists and the audit log. */
export const useCloseReport = () => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: ({ id, action, decision }: {
            id: string;
            action: "resolve" | "dismiss";
            decision: ReportDecision;
        }): Promise<CloseResult> => action === "resolve"
            ? resolveReport(id, decision)
            : dismissReport(id, { note: decision.note }),
        onSuccess: (_data, { decision }) => {
            queryClient.invalidateQueries({ queryKey: queryKeys.reports.root() });
            queryClient.invalidateQueries({ queryKey: queryKeys.audit.all() });
            if (decision.delete_file) {
                queryClient.invalidateQueries({ queryKey: ["admin", "files"] });
                queryClient.invalidateQueries({ queryKey: ["files"] });
            }
        },
    });
};
