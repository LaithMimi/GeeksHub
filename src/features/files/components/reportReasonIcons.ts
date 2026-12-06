import type { ElementType } from "react";
import { AlertTriangle, CalendarX, Copy, Copyright, MoreHorizontal } from "lucide-react";
import type { ReportReason } from "@/features/files/api/reportService";

/** One icon per report reason, shared by the report dialog and the admin Reports page. */
export const REASON_ICONS: Record<ReportReason, ElementType> = {
    wrong: AlertTriangle,
    outdated: CalendarX,
    duplicate: Copy,
    copyright: Copyright,
    other: MoreHorizontal,
};
