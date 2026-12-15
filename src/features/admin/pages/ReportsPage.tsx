/**
 * Reports — files students flagged as wrong, outdated, duplicate, copyright,
 * or other. Open reports are a queue (oldest first); staff dismiss, resolve,
 * or resolve by deleting the file. The reporter is told the outcome, and an
 * optional note goes with it.
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CheckCircle2, ExternalLink, Flag, Trash2, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { ApiError } from "@/lib/apiClient";
import { cn } from "@/lib/utils";
import { queryKeys } from "@/lib/queryKeys";
import { safeDistanceToNow, useDateLocale } from "@/i18n/dateLocale";
import { REASON_ICONS } from "@/features/files/components/reportReasonIcons";
import {
    REPORT_NOTE_MAX_LENGTH, type FileReport, type ReportFilter,
} from "@/features/admin/api/reportsService";
import { useCloseReport, useOpenReportCount, useReports } from "@/features/admin/hooks/useReports";
import { useLocalizedName } from "@/i18n/catalogName";

const FILTERS: ReportFilter[] = ["open", "resolved", "dismissed", "all"];

type Decision = "dismiss" | "resolve" | "delete";

export default function ReportsPage() {
    const { t } = useTranslation();
    const [filter, setFilter] = useState<ReportFilter>("open");
    const {
        data: reports, isLoading, error, hasNextPage, fetchNextPage, isFetchingNextPage,
    } = useReports(filter);
    const { data: openCount } = useOpenReportCount();

    return (
        <div className="animate-fade-in max-w-3xl mx-auto pb-20">
            <div className="py-4 mb-6">
                <div className="flex items-center gap-3 mb-1">
                    <Flag className="h-5 w-5 text-amber-400" />
                    <h1 className="text-[28px] font-display font-bold text-foreground tracking-[-0.03em]">
                        {t("reports.title")}
                    </h1>
                </div>
                <p className="text-[13px] text-muted-foreground ms-8">{t("reports.subtitle")}</p>
            </div>

            <div
                role="radiogroup"
                aria-label={t("reports.filterLabel")}
                className="inline-flex flex-wrap gap-1 rounded-xl bg-foreground/5 p-1 mb-5"
            >
                {FILTERS.map((f) => (
                    <button
                        key={f}
                        type="button"
                        role="radio"
                        aria-checked={filter === f}
                        onClick={() => setFilter(f)}
                        className={cn(
                            "rounded-lg px-3 py-1.5 text-[13px] font-medium transition-colors",
                            "focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40",
                            filter === f
                                ? "bg-background text-foreground shadow-sm"
                                : "text-muted-foreground hover:text-foreground",
                        )}
                    >
                        {t(`reports.filters.${f}`)}
                        {f === "open" && openCount ? (
                            <span className="ms-1.5 rounded-full bg-amber-500/15 px-1.5 text-xs text-amber-400 [.light_&]:text-amber-700 tabular-nums">
                                {openCount}
                            </span>
                        ) : null}
                    </button>
                ))}
            </div>

            {isLoading ? (
                <div className="space-y-3" aria-busy="true">
                    {[1, 2, 3].map((i) => (
                        <div key={i} className="liquid-glass-subtle rounded-xl px-5 py-4 space-y-2">
                            <Skeleton className="h-4 w-1/3" />
                            <Skeleton className="h-5 w-2/3" />
                            <Skeleton className="h-3 w-1/2" />
                        </div>
                    ))}
                </div>
            ) : error && !reports ? (
                <p role="alert" className="text-center py-16 text-muted-foreground text-[14px]">
                    {t("reports.loadFailed")}
                </p>
            ) : !reports || reports.length === 0 ? (
                <div className="text-center py-16">
                    <Flag className="h-10 w-10 mx-auto text-muted-foreground/70 mb-3" />
                    <p className="text-[14px] text-muted-foreground">
                        {filter === "open" ? t("reports.emptyOpen") : t("reports.empty")}
                    </p>
                </div>
            ) : (
                <>
                    <ul className="space-y-3">
                        {reports.map((r) => <ReportCard key={r.id} report={r} />)}
                    </ul>
                    {hasNextPage && (
                        <div className="mt-4 flex justify-center">
                            <Button
                                variant="outline"
                                size="sm"
                                onClick={() => fetchNextPage().then((r) => {
                                    // Keep what's loaded; the button stays for a retry.
                                    if (r.isError) toast.error(t("reports.loadFailed"));
                                })}
                                disabled={isFetchingNextPage}
                            >
                                {isFetchingNextPage ? t("reports.loadingMore") : t("reports.showMore")}
                            </Button>
                        </div>
                    )}
                </>
            )}
        </div>
    );
}

function ReportCard({ report }: { report: FileReport }) {
    const { t } = useTranslation();
    const { pick } = useLocalizedName();
    const dateLocale = useDateLocale();
    const queryClient = useQueryClient();
    const close = useCloseReport();
    const [decision, setDecision] = useState<Decision | null>(null);
    const [note, setNote] = useState("");
    const Icon = REASON_ICONS[report.reason];
    const isOpen = report.status === "open";
    const fileLink = `/courses/${report.courseId}/files/${report.materialId}`;

    const cancel = () => {
        if (close.isPending) return;
        setDecision(null);
        setNote("");
    };

    const confirm = () => {
        if (!decision) return;
        const trimmed = note.trim() || undefined;
        close.mutate(
            {
                id: report.id,
                action: decision === "dismiss" ? "dismiss" : "resolve",
                decision: { note: trimmed, delete_file: decision === "delete" },
            },
            {
                onSuccess: (data) => {
                    toast.success(
                        decision === "dismiss" ? t("reports.toast.dismissed")
                            : decision === "delete" ? t("reports.toast.deleted", { count: data.closed })
                            : t("reports.toast.resolved"),
                    );
                },
                onError: (err) => {
                    if (err instanceof ApiError && (err.status === 409 || err.status === 404)) {
                        toast.info(t("reports.toast.alreadyClosed"));
                        queryClient.invalidateQueries({ queryKey: queryKeys.reports.root() });
                    } else {
                        toast.error(t("reports.toast.failed"));
                    }
                },
            },
        );
    };

    return (
        <li className="liquid-glass-subtle rounded-xl px-5 py-4">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mb-1.5">
                <span className="inline-flex items-center gap-1.5 rounded-md bg-amber-500/10 px-2 py-0.5 text-[12px] font-medium text-amber-400 [.light_&]:text-amber-700">
                    <Icon className="h-3.5 w-3.5" />
                    {t(`reportFile.reasons.${report.reason}.label`)}
                </span>
                {isOpen && report.openOnFile > 1 && (
                    <span className="rounded-md bg-red-500/10 px-2 py-0.5 text-[12px] text-red-400 [.light_&]:text-red-700">
                        {t("reports.pileUp", { count: report.openOnFile })}
                    </span>
                )}
                {!isOpen && <StatusChip status={report.status} />}
            </div>

            <Link
                to={fileLink}
                target="_blank"
                rel="noopener noreferrer"
                className="group inline-flex items-center gap-1.5 text-[15px] font-semibold text-foreground hover:underline"
                dir="auto"
            >
                {report.materialTitle}
                <ExternalLink className="h-3.5 w-3.5 text-muted-foreground opacity-60 group-hover:opacity-100" />
                <span className="sr-only">{t("reports.opensNewTab")}</span>
            </Link>
            <p className="text-[12px] text-muted-foreground">
                <span dir="auto">{pick(report.courseName, report.courseNameHe, report.courseNameAr)}</span>
                {report.uploader && <> · {t("reports.uploadedBy", { name: report.uploader.name })}</>}
            </p>

            {report.details && (
                <blockquote className="mt-3 border-s-2 border-border ps-3 text-[13px] text-foreground/90 whitespace-pre-wrap break-words" dir="auto">
                    {report.details}
                </blockquote>
            )}

            <p className="mt-2 text-[12px] text-muted-foreground">
                {t("reports.reportedBy", {
                    name: report.reporter?.name ?? t("reports.deletedUser"),
                    when: safeDistanceToNow(report.createdAt, dateLocale),
                })}
            </p>

            {!isOpen && (
                <div className="mt-3 rounded-lg bg-foreground/5 px-3 py-2 text-[12px] text-muted-foreground">
                    {t("reports.closedBy", {
                        name: report.resolvedBy?.name ?? t("reports.deletedUser"),
                        when: safeDistanceToNow(report.resolvedAt, dateLocale),
                    })}
                    {report.resolutionNote && (
                        <p className="mt-1 text-foreground/90 whitespace-pre-wrap break-words" dir="auto">
                            {report.resolutionNote}
                        </p>
                    )}
                </div>
            )}

            {isOpen && decision === null && (
                <div className="mt-4 flex flex-wrap gap-2">
                    <Button size="sm" variant="outline" onClick={() => setDecision("dismiss")} className="gap-1.5">
                        <XCircle className="h-4 w-4" />
                        {t("reports.actions.dismiss")}
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => setDecision("resolve")} className="gap-1.5">
                        <CheckCircle2 className="h-4 w-4" />
                        {t("reports.actions.resolve")}
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => setDecision("delete")}
                        className="gap-1.5 text-destructive-ink hover:text-destructive-ink border-destructive/40 hover:bg-destructive/10">
                        <Trash2 className="h-4 w-4" />
                        {t("reports.actions.delete")}
                    </Button>
                </div>
            )}

            {isOpen && decision !== null && (
                <div
                    className={cn(
                        "mt-4 rounded-lg border p-3 space-y-3",
                        decision === "delete" ? "border-destructive/40 bg-destructive/5" : "border-border",
                    )}
                    onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); cancel(); } }}
                >
                    <p className="text-[13px] text-foreground" role={decision === "delete" ? "alert" : undefined}>
                        {t(`reports.confirm.${decision}`, { count: report.openOnFile })}
                    </p>
                    <div className="grid gap-1.5">
                        <Label htmlFor={`note-${report.id}`} className="text-[12px]">
                            {t("reports.note")}{" "}
                            <span className="text-muted-foreground">{t("feedback.optional")}</span>
                        </Label>
                        <Textarea
                            id={`note-${report.id}`}
                            value={note}
                            onChange={(e) => setNote(e.target.value)}
                            placeholder={t("reports.notePlaceholder")}
                            maxLength={REPORT_NOTE_MAX_LENGTH}
                            readOnly={close.isPending}
                            rows={2}
                            autoFocus
                        />
                    </div>
                    <div className="flex flex-wrap justify-end gap-2">
                        <Button size="sm" variant="ghost" onClick={cancel} disabled={close.isPending}>
                            {t("common.cancel")}
                        </Button>
                        <Button
                            size="sm"
                            variant={decision === "delete" ? "destructive" : "default"}
                            onClick={confirm}
                            disabled={close.isPending}
                        >
                            {close.isPending ? t("reports.working") : t(`reports.confirmCta.${decision}`)}
                        </Button>
                    </div>
                </div>
            )}
        </li>
    );
}

function StatusChip({ status }: { status: "resolved" | "dismissed" | "open" }) {
    const { t } = useTranslation();
    const resolved = status === "resolved";
    return (
        <span className={cn(
            "inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[12px]",
            resolved
                ? "bg-emerald-500/10 text-emerald-400 [.light_&]:text-emerald-700"
                : "bg-foreground/5 text-muted-foreground",
        )}>
            {resolved ? <CheckCircle2 className="h-3.5 w-3.5" /> : <XCircle className="h-3.5 w-3.5" />}
            {t(`reports.status.${status}`)}
        </span>
    );
}
