/**
 * ============================================================================
 * AUDIT QUERY HOOKS
 * ============================================================================
 * 
 * TanStack Query hooks for audit log queries (admin only).
 * ============================================================================
 */

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { queryKeys } from "@/lib/queryKeys";
import { listAuditLogs, listAuditLogsPage, type AuditLogFilters } from "@/features/admin/api/auditService";
import type { AuditPageQuery } from "@/types/domain";

/**
 * Fetches audit log entries with optional filters.
 */
export const useAuditLogs = (filters?: AuditLogFilters) => useQuery({
    queryKey: queryKeys.audit.filtered(filters),
    queryFn: () => listAuditLogs(filters)
});

/**
 * One server-side page of the audit log. Keeps showing the previous page
 * while the next one loads, so paging and typing don't flash a skeleton.
 */
export const useAuditLogsPage = (query: AuditPageQuery) => useQuery({
    queryKey: queryKeys.audit.page(query),
    queryFn: () => listAuditLogsPage(query),
    placeholderData: keepPreviousData,
});
