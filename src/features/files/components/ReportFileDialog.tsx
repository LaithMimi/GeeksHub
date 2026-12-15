/**
 * Report a file to staff: a reason (required), details (required for
 * "other"), and a toolbar trigger. One open report per student per file:
 * the server answers 409 for a second, which we show as "already reported".
 */
import * as React from "react";
import { Check, Flag } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import {
    Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ApiError } from "@/lib/apiClient";
import { cn } from "@/lib/utils";
import {
    REPORT_DETAILS_MAX_LENGTH, REPORT_REASONS, type ReportReason,
} from "@/features/files/api/reportService";
import { useReportFile } from "@/features/files/hooks/useReportFile";
import { REASON_ICONS } from "@/features/files/components/reportReasonIcons";

interface ReportFileDialogProps {
    fileId: string;
    fileTitle: string;
    /** "icon" for the viewer toolbar, "text" for the no-preview screens */
    trigger?: "icon" | "text";
}

export function ReportFileDialog({ fileId, fileTitle, trigger = "icon" }: ReportFileDialogProps) {
    const { t } = useTranslation();
    const [open, setOpen] = React.useState(false);
    const [reason, setReason] = React.useState<ReportReason | "">("");
    const [details, setDetails] = React.useState("");
    const [error, setError] = React.useState<string | null>(null);
    const radioRefs = React.useRef<(HTMLButtonElement | null)[]>([]);
    const report = useReportFile(fileId);

    const detailsRequired = reason === "other";
    const trimmed = details.trim();
    const canSubmit = reason !== "" && (!detailsRequired || trimmed.length > 0) && !report.isPending;

    const reset = () => {
        setReason("");
        setDetails("");
        setError(null);
    };

    const handleOpenChange = (next: boolean) => {
        if (!next && report.isPending) return; // don't drop a submit in flight
        if (!next) reset();
        setOpen(next);
    };

    // Roving tabindex + arrow keys, per the WAI-ARIA radio pattern.
    const focusRadioAt = (index: number) => {
        const count = REPORT_REASONS.length;
        const next = ((index % count) + count) % count;
        setReason(REPORT_REASONS[next]);
        radioRefs.current[next]?.focus();
    };

    const handleRadioKeyDown = (e: React.KeyboardEvent, index: number) => {
        const moves: Record<string, number> = {
            ArrowDown: index + 1, ArrowRight: index + 1,
            ArrowUp: index - 1, ArrowLeft: index - 1,
            Home: 0, End: REPORT_REASONS.length - 1,
        };
        if (e.key in moves) {
            e.preventDefault();
            focusRadioAt(moves[e.key]);
        }
    };

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (!canSubmit) return;
        setError(null);
        report.mutate(
            { reason, details: trimmed || undefined },
            {
                onSuccess: () => {
                    toast.success(t("reportFile.sent"));
                    reset();
                    setOpen(false);
                },
                onError: (err) => {
                    if (err instanceof ApiError && err.status === 409) {
                        toast.info(t("reportFile.already"));
                        reset();
                        setOpen(false);
                    } else if (err instanceof ApiError && err.status === 429) {
                        setError(t("reportFile.tooMany"));
                    } else {
                        setError(t("reportFile.failed"));
                    }
                },
            },
        );
    };

    return (
        <>
            {trigger === "icon" ? (
                <button
                    type="button"
                    onClick={() => setOpen(true)}
                    aria-label={t("reportFile.open")}
                    title={t("reportFile.open")}
                    className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-foreground/10 transition-all"
                >
                    <Flag className="h-4 w-4" />
                </button>
            ) : (
                <button
                    type="button"
                    onClick={() => setOpen(true)}
                    className="mt-3 inline-flex items-center gap-1.5 text-[13px] text-muted-foreground hover:text-foreground transition-colors"
                >
                    <Flag className="h-3.5 w-3.5" />
                    {t("reportFile.open")}
                </button>
            )}

            <Dialog open={open} onOpenChange={handleOpenChange}>
                <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-[480px]">
                    <form onSubmit={handleSubmit}>
                        <DialogHeader>
                            <DialogTitle>{t("reportFile.title")}</DialogTitle>
                            <DialogDescription>
                                {t("reportFile.body", { title: fileTitle })}
                            </DialogDescription>
                        </DialogHeader>

                        <div className="grid gap-4 py-4">
                            <div className="grid gap-2">
                                <Label id="report-reason-label">{t("reportFile.reason")}</Label>
                                <div role="radiogroup" aria-labelledby="report-reason-label" className="grid gap-1.5">
                                    {REPORT_REASONS.map((r, index) => {
                                        const Icon = REASON_ICONS[r];
                                        const selected = reason === r;
                                        const tabbable = selected || (reason === "" && index === 0);
                                        return (
                                            <button
                                                key={r}
                                                ref={(el) => { radioRefs.current[index] = el; }}
                                                type="button"
                                                role="radio"
                                                aria-checked={selected}
                                                tabIndex={tabbable ? 0 : -1}
                                                onClick={() => setReason(r)}
                                                onKeyDown={(e) => handleRadioKeyDown(e, index)}
                                                className={cn(
                                                    "flex items-center gap-3 rounded-xl border px-3 py-2.5 text-start transition-colors",
                                                    "focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40",
                                                    selected
                                                        ? "border-primary/50 bg-primary/10"
                                                        : "border-border hover:bg-muted/50",
                                                )}
                                            >
                                                <span className={cn(
                                                    "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg",
                                                    selected ? "bg-primary/15 text-primary-ink" : "bg-muted text-muted-foreground",
                                                )}>
                                                    <Icon className="h-4 w-4" />
                                                </span>
                                                <span className="min-w-0 flex-1">
                                                    <span className="block text-sm font-medium text-foreground">
                                                        {t(`reportFile.reasons.${r}.label`)}
                                                    </span>
                                                    <span className="block text-xs text-muted-foreground">
                                                        {t(`reportFile.reasons.${r}.hint`)}
                                                    </span>
                                                </span>
                                                {selected && <Check className="h-4 w-4 shrink-0 text-primary-ink" />}
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>

                            <div className="grid gap-2">
                                <Label htmlFor="report-details">
                                    {t("reportFile.details")}{" "}
                                    {!detailsRequired && (
                                        <span className="text-muted-foreground">{t("feedback.optional")}</span>
                                    )}
                                </Label>
                                <Textarea
                                    id="report-details"
                                    value={details}
                                    onChange={(e) => setDetails(e.target.value)}
                                    placeholder={t("reportFile.detailsPlaceholder")}
                                    maxLength={REPORT_DETAILS_MAX_LENGTH}
                                    required={detailsRequired}
                                    aria-invalid={detailsRequired && trimmed.length === 0 ? true : undefined}
                                    readOnly={report.isPending}
                                    rows={3}
                                />
                                {detailsRequired && (
                                    <p className="text-xs text-muted-foreground">{t("reportFile.detailsRequired")}</p>
                                )}
                            </div>

                            {error && (
                                <p role="alert" className="text-sm text-destructive-ink">{error}</p>
                            )}
                        </div>

                        <DialogFooter>
                            <Button type="button" variant="outline" onClick={() => handleOpenChange(false)}
                                disabled={report.isPending}>
                                {t("common.cancel")}
                            </Button>
                            <Button type="submit" disabled={!canSubmit}>
                                {report.isPending ? t("reportFile.sending") : t("reportFile.send")}
                            </Button>
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>
        </>
    );
}
