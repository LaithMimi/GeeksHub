import { api } from "@/lib/apiClient";
import type { AuditAction, AuditLogEntry, AuditPageQuery, Paginated } from "@/types/domain";

export interface AuditLogFilters {
    action?: AuditAction;
    actorId?: string;
    limit?: number;
}

/**
 * Lists audit log entries with optional filters.
 * @backend GET /api/v1/admin/audit-logs
 */
export const listAuditLogs = async (filters?: AuditLogFilters): Promise<AuditLogEntry[]> => {
    const params = new URLSearchParams();
    if (filters?.action) params.append("action", filters.action);
    if (filters?.actorId) params.append("actorId", filters.actorId);
    if (filters?.limit) params.append("limit", filters.limit.toString());

    return await api<AuditLogEntry[]>(`/admin/audit-logs?${params.toString()}`);
};

/**
 * One page of the audit log, newest first, optionally searched and filtered.
 * @backend GET /api/v1/admin/audit-logs?page=...
 */
export const listAuditLogsPage = async (query: AuditPageQuery): Promise<Paginated<AuditLogEntry>> => {
    const params = new URLSearchParams({ page: String(query.page), limit: String(query.limit) });
    if (query.search) params.append("search", query.search);
    if (query.action) params.append("action", query.action);

    return await api<Paginated<AuditLogEntry>>(`/admin/audit-logs?${params.toString()}`);
};
