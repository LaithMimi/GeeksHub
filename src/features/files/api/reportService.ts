import { api } from "@/lib/apiClient";

export const REPORT_REASONS = ["wrong", "outdated", "duplicate", "copyright", "other"] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

/** Mirrors REPORT_DETAILS_MAX_LENGTH in server/schemas.py. */
export const REPORT_DETAILS_MAX_LENGTH = 1000;

export interface NewReport {
    reason: ReportReason;
    details?: string;
}

/**
 * Reports a file to staff. 409 when the user already has an open report on it.
 * @backend POST /api/v1/files/{fileId}/report
 */
export const reportFile = (fileId: string, report: NewReport) =>
    api<{ id: string; status: "open" }>(`/files/${fileId}/report`, {
        method: "POST",
        body: JSON.stringify(report),
    });
