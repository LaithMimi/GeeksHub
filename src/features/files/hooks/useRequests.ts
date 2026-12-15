/**
 * ============================================================================
 * REQUEST QUERY HOOKS
 * ============================================================================
 *
 * TanStack Query hooks for file request operations (create, list, withdraw,
 * admin approval/rejection). Includes queries and mutations with toast + undo.
 *
 * ============================================================================
 * BACKEND ALIGNMENT NOTES
 * ============================================================================
 *
 * - All user identity is derived server-side from the HTTP-Only JWT cookie.
 *   No userId, adminId, or adminName is passed in any request payload.
 *
 * - useMyRequests: no userId param — query key is simply ['my-requests'].
 *
 * - useWithdrawRequest: mutationFn only sends requestId.
 *   Cache invalidation uses the stable ['my-requests'] key.
 *
 * - useApproveRequest / useRejectRequest / useBulkApprove / useBulkReject:
 *   admin identity is stripped from all service call arguments.
 *   The backend reads adminId and adminName from the JWT claims for audit logs.
 *
 * ============================================================================
 */

import i18n from "@/i18n";
import { keepPreviousData, useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
    createFileRequest,
    listMyRequests,
    listAllRequests,
    listRequestsPage,
    listPendingRequests,
    approveRequest,
    rejectRequest,
    renameRequest,
    bulkApprove,
    bulkReject,
    withdrawRequest,
    getRequestStats,
    undoApprove,
    undoReject,
    getRequestPreviewUrl,
} from "@/features/files/api/requestService";
import { toast } from "sonner";
import { toastError } from "@/lib/errors";
import type { RejectReason, FileStatus, RequestPageQuery } from "@/types/domain";
import { queryKeys } from "@/lib/queryKeys";

function invalidateAdmin(qc: ReturnType<typeof useQueryClient>): void {
    qc.invalidateQueries({ queryKey: queryKeys.requests.all() });
    qc.invalidateQueries({ queryKey: queryKeys.requests.stats() });
    qc.invalidateQueries({ queryKey: queryKeys.audit.all() });
}

// ============================================================================
// USER HOOKS
// ============================================================================

/**
 * Fetches the current user's file requests.
 * No userId param — backend resolves identity from the JWT cookie.
 */
export const useMyRequests = () =>
    useQuery({
        queryKey: queryKeys.requests.mine(),
        queryFn: listMyRequests,
    });

/**
 * Mutation to create a new file request.
 * userId is NOT included in the payload — backend extracts it from the JWT.
 */
export const useCreateRequest = () => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: createFileRequest,
        onSuccess: () => {
            // Stable key — no userId segment needed anymore
            queryClient.invalidateQueries({ queryKey: queryKeys.requests.mine() });
            toast.success(i18n.t("requests.toast.submitted"));
        },
        onError: (err) => {
            toastError(err, {
                context: "upload",
                fallbackMessage: i18n.t("requests.toast.submitFailed"),
            });
        },
    });
};

/**
 * Mutation to withdraw a pending file request.
 * userId is NOT sent — backend validates ownership via JWT.
 */
export const useWithdrawRequest = () => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: ({ requestId }: { requestId: string }) =>
            withdrawRequest(requestId),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: queryKeys.requests.mine() });
            toast.success(i18n.t("requests.toast.withdrawn"));
        },
        onError: (err) => {
            toastError(err, { fallbackMessage: i18n.t("requests.toast.withdrawFailed") });
        },
    });
};

// ============================================================================
// ADMIN HOOKS
// ============================================================================

/**
 * Fetches the secure preview URL for a pending request.
 */
export const useRequestPreviewUrl = (requestId?: string) =>
    useQuery({
        queryKey: queryKeys.requests.preview(requestId),
        queryFn: () => getRequestPreviewUrl(requestId!),
        enabled: !!requestId,
        staleTime: 1000 * 60 * 5, // 5 minutes
    });

/**
 * Fetches all file requests with optional status filter (admin only).
 */
export const useAllRequests = (filters?: { status?: FileStatus }) =>
    useQuery({
        queryKey: queryKeys.requests.filtered(filters),
        queryFn: () => listAllRequests(filters),
    });

/**
 * Fetches one server-side page of the moderation queue (admin only).
 * Keeps the previous page on screen while the next one loads, so paging and
 * typing in search don't flash a skeleton. Mutations invalidate it through
 * the shared "admin-requests" prefix.
 */
export const useRequestsPage = (query: RequestPageQuery) =>
    useQuery({
        queryKey: queryKeys.requests.page(query),
        queryFn: () => listRequestsPage(query),
        placeholderData: keepPreviousData,
    });

/**
 * Fetches only pending file requests (admin only).
 */
export const usePendingRequests = () =>
    useQuery({
        queryKey: queryKeys.requests.filtered({ status: "pending" }),
        queryFn: listPendingRequests,
    });

/**
 * Fetches aggregate request stats for the admin dashboard.
 * Refreshes automatically every 30 seconds.
 */
export const useRequestStats = () =>
    useQuery({
        queryKey: queryKeys.requests.stats(),
        queryFn: getRequestStats,
        refetchInterval: 30_000,
    });

/**
 * Mutation to approve a file request with undo support.
 * Admin identity comes from the JWT — not passed as arguments.
 */
export const useApproveRequest = () => {
    const queryClient = useQueryClient();

    const invalidateAdmin = () => {
        queryClient.invalidateQueries({ queryKey: queryKeys.requests.all() });
        queryClient.invalidateQueries({ queryKey: queryKeys.requests.stats() });
        queryClient.invalidateQueries({ queryKey: queryKeys.audit.all() });
    };

    return useMutation({
        mutationFn: ({ requestId }: { requestId: string }) =>
            approveRequest(requestId),
        onSuccess: (result, variables) => {
            invalidateAdmin();

            if (result) {
                toast.success(i18n.t("requests.toast.approved", { title: result.title }), {
                    action: {
                        label: i18n.t("common.undo"),
                        onClick: async () => {
                            await undoApprove(variables.requestId);
                            invalidateAdmin();
                            toast.info(i18n.t("requests.toast.approvalUndone"));
                        },
                    },
                });
            }
        },
        onError: (err) => {
            toastError(err, { fallbackMessage: i18n.t("requests.toast.approveFailed") });
        },
    });
};

/**
 * Mutation to reject a file request with undo support.
 * Admin identity comes from the JWT — not passed as arguments.
 */
export const useRejectRequest = () => {
    const queryClient = useQueryClient();

    const invalidateAdmin = () => {
        queryClient.invalidateQueries({ queryKey: queryKeys.requests.all() });
        queryClient.invalidateQueries({ queryKey: queryKeys.requests.stats() });
        queryClient.invalidateQueries({ queryKey: queryKeys.audit.all() });
    };

    return useMutation({
        mutationFn: ({
            requestId,
            reason,
            note,
        }: {
            requestId: string;
            reason: RejectReason;
            note?: string;
        }) => rejectRequest(requestId, reason, note),
        onSuccess: (result, variables) => {
            invalidateAdmin();

            if (result) {
                toast.success(i18n.t("requests.toast.rejected", { title: result.title }), {
                    action: {
                        label: i18n.t("common.undo"),
                        onClick: async () => {
                            await undoReject(variables.requestId);
                            invalidateAdmin();
                            toast.info(i18n.t("requests.toast.rejectionUndone"));
                        },
                    },
                });
            }
        },
        onError: (err) => {
            toastError(err, { fallbackMessage: i18n.t("requests.toast.rejectFailed") });
        },
    });
};

/**
 * Mutation to rename (edit the title of) a file request.
 * Admin identity comes from the JWT — not passed as arguments.
 */
export const useRenameRequest = () => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: ({ requestId, title }: { requestId: string; title: string }) =>
            renameRequest(requestId, title),
        onSuccess: (result) => {
            queryClient.invalidateQueries({ queryKey: queryKeys.requests.all() });
            queryClient.invalidateQueries({ queryKey: queryKeys.audit.all() });
            // If the request was already approved, the catalog file lists/detail
            // carry the old title — invalidate the whole ["files"] prefix.
            queryClient.invalidateQueries({ queryKey: ["files"] });
            toast.success(i18n.t("requests.toast.renamed", { title: result.title }));
        },
        onError: (err) => {
            toastError(err, { fallbackMessage: i18n.t("requests.toast.renameFailed") });
        },
    });
};

/**
 * Mutation to bulk approve requests.
 * Admin identity comes from the JWT — not passed as arguments.
 */
export const useBulkApprove = () => {
    const queryClient = useQueryClient();


    return useMutation({
        mutationFn: (requestIds: string[]) => bulkApprove(requestIds),
        onSuccess: (result) => {
            invalidateAdmin(queryClient);
            toast.success(
                i18n.t("requests.toast.bulkApproved", { count: result.approved }) +
                (result.skipped > 0 ? " " + i18n.t("requests.toast.skipped", { count: result.skipped }) : "")
            );
        },
        onError: (err) => {
            toastError(err, { fallbackMessage: i18n.t("requests.toast.bulkApproveFailed") });
        },
    });
};

/**
 * Mutation to bulk reject requests.
 * Admin identity comes from the JWT — not passed as arguments.
 */
export const useBulkReject = () => {
    const queryClient = useQueryClient();


    return useMutation({
        mutationFn: ({
            requestIds,
            reason,
        }: {
            requestIds: string[];
            reason: RejectReason;
        }) => bulkReject(requestIds, reason),
        onSuccess: (result) => {
            invalidateAdmin(queryClient);
            toast.success(
                i18n.t("requests.toast.bulkRejected", { count: result.rejected }) +
                (result.skipped > 0 ? " " + i18n.t("requests.toast.skipped", { count: result.skipped }) : "")
            );
        },
        onError: (err) => {
            toastError(err, { fallbackMessage: i18n.t("requests.toast.bulkRejectFailed") });
        },
    });
};