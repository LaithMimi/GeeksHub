import { api } from "@/lib/apiClient";
import type { ReportReason } from "@/features/files/api/reportService";

export type ReportStatus = "open" | "resolved" | "dismissed";
export type ReportFilter = ReportStatus | "all";

/** Mirrors REPORT_NOTE_MAX_LENGTH in server/schemas.py. */
export const REPORT_NOTE_MAX_LENGTH = 500;

export interface ReportPerson {
    id: string | null;
    name: string;
}

export interface FileReport {
    id: string;
    materialId: string;
    materialTitle: string;
    courseId: string;
    courseName: string;
    courseNameHe?: string | null;
    courseNameAr?: string | null;
    uploader: ReportPerson | null;
    /** null once the reporter's account is deleted */
    reporter: ReportPerson | null;
    reason: ReportReason;
    details: string | null;
    status: ReportStatus;
    resolvedBy: ReportPerson | null;
    resolvedAt: string | null;
    resolutionNote: string | null;
    createdAt: string;
    /** Open reports on the same file, this one included when open. */
    openOnFile: number;
}

export interface ReportDecision {
    note?: string;
    /** resolve only: delete the file (closes every open report on it) */
    delete_file?: boolean;
}

/** Page size of the staff reports list. */
export const REPORTS_PAGE_SIZE = 50;

/** @backend GET /api/v1/admin/reports?status=&offset=&limit= */
export const listReports = (status: ReportFilter, offset = 0) =>
    api<FileReport[]>(`/admin/reports?status=${status}&offset=${offset}&limit=${REPORTS_PAGE_SIZE}`);

/** @backend GET /api/v1/admin/reports/count */
export const countOpenReports = () => api<{ open: number }>("/admin/reports/count");

/** @backend POST /api/v1/admin/reports/{id}/resolve */
export const resolveReport = (id: string, decision: ReportDecision) =>
    api<{ status: "resolved"; deletedFile: boolean; closed: number }>(`/admin/reports/${id}/resolve`, {
        method: "POST",
        body: JSON.stringify(decision),
    });

/** @backend POST /api/v1/admin/reports/{id}/dismiss */
export const dismissReport = (id: string, decision: Pick<ReportDecision, "note">) =>
    api<{ status: "dismissed"; closed: number }>(`/admin/reports/${id}/dismiss`, {
        method: "POST",
        body: JSON.stringify(decision),
    });
