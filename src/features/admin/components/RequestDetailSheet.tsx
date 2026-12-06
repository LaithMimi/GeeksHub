/**
 * RequestDetailSheet Component
 *
 * A side panel for viewing file request details with:
 * - File metadata display
 * - Notes from uploader
 * - Possible duplicate warning (collapsible)
 * - Sticky approve/reject buttons
 */

import * as React from "react";
import { safeFormat, useDateLocale } from "@/i18n/dateLocale";
import { useTranslation } from "react-i18next";
import { materialTypeLabel } from "@/i18n/labels";
import { FileText, Calendar, User, BookOpen, Tag, AlertTriangle, CheckCircle2, XCircle, Maximize2, ChevronLeft, ChevronRight, ZoomIn, ZoomOut, RotateCw, Pencil, Check, X } from "lucide-react";
import { Document, Page, pdfjs } from "react-pdf";
import "react-pdf/dist/Page/AnnotationLayer.css";
import "react-pdf/dist/Page/TextLayer.css";

pdfjs.GlobalWorkerOptions.workerSrc = `//unpkg.com/pdfjs-dist@${pdfjs.version}/build/pdf.worker.min.mjs`;

// Recoverable-but-malformed PDFs flood the console with non-actionable warnings
// ("getHexString - ignoring invalid character", "Indexing all PDF objects").
// pdf.js renders them anyway, so cap its log level at errors. Module-level constant
// keeps a stable reference so react-pdf doesn't reload the document each render.
const PDF_OPTIONS = { verbosity: pdfjs.VerbosityLevel.ERRORS } as const;
import { useRequestPreviewUrl } from "@/features/files/hooks/useRequests";
import {
    Sheet,
    SheetContent,
    SheetDescription,
    SheetHeader,
    SheetTitle,
} from "@/components/ui/sheet";
import {
    Dialog,
    DialogContent,
    DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import {
    Collapsible,
    CollapsibleContent,
    CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { RejectDialog } from "./RejectDialog";
import type { FileRequest, RejectReason } from "@/types/domain";
import { rejectReasonLabel } from "@/lib/constants";
import { useLocalizedName } from "@/i18n/catalogName";

interface RequestDetailSheetProps {
    request: FileRequest | null;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onApprove: (requestId: string) => void;
    onReject: (requestId: string, reason: RejectReason, note?: string) => void;
    onRename?: (requestId: string, title: string) => void;
    isApproving?: boolean;
    isRejecting?: boolean;
    isRenaming?: boolean;
}

export function RequestDetailSheet({
    request,
    open,
    onOpenChange,
    onApprove,
    onReject,
    onRename,
    isApproving = false,
    isRejecting = false,
    isRenaming = false,
}: RequestDetailSheetProps) {
    const { t, i18n } = useTranslation();
    const { pick } = useLocalizedName();
    const dateLocale = useDateLocale();
    const { data: previewData, isLoading: isLoadingPreview } = useRequestPreviewUrl(open && request ? request.id : undefined);

    // getRequestPreviewUrl builds a blob object URL via URL.createObjectURL; revoke
    // it when it changes or the sheet unmounts so previewed PDFs aren't leaked.
    React.useEffect(() => {
        const url = previewData?.url;
        return () => {
            if (url) URL.revokeObjectURL(url);
        };
    }, [previewData?.url]);

    const [rejectDialogOpen, setRejectDialogOpen] = React.useState(false);
    const [duplicateWarningOpen, setDuplicateWarningOpen] = React.useState(false);
    const [fullscreenOpen, setFullscreenOpen] = React.useState(false);

    // Inline title editing (admin rename)
    const [isEditingTitle, setIsEditingTitle] = React.useState(false);
    const [titleDraft, setTitleDraft] = React.useState("");

    // Leaving edit mode whenever the sheet closes or a different request loads
    // avoids a stale draft bleeding across requests.
    React.useEffect(() => {
        setIsEditingTitle(false);
    }, [request?.id, open]);

    // Fullscreen viewer state
    const [numPages, setNumPages] = React.useState<number | null>(null);
    const [pageNumber, setPageNumber] = React.useState(1);
    const [scale, setScale] = React.useState(1.0);
    const [rotation, setRotation] = React.useState(0);

    const handleFullscreenOpen = () => {
        setPageNumber(1);
        setScale(1.0);
        setRotation(0);
        setNumPages(null);
        setFullscreenOpen(true);
    };

    if (!request) return null;

    const isPending = request.status === "pending";

    const handleApprove = () => {
        onApprove(request.id);
    };

    const handleReject = (reason: RejectReason, note?: string) => {
        onReject(request.id, reason, note);
        setRejectDialogOpen(false);
    };

    const startEditingTitle = () => {
        setTitleDraft(request.title);
        setIsEditingTitle(true);
    };

    const handleSaveTitle = () => {
        const trimmed = titleDraft.trim();
        if (!trimmed || trimmed === request.title) {
            setIsEditingTitle(false);
            return;
        }
        onRename?.(request.id, trimmed);
        setIsEditingTitle(false);
    };

    const statusBadge = {
        pending: <Badge variant="outline" className="bg-amber-500/15 text-amber-400 border-amber-500/30">{t("uploads.status.pending")}</Badge>,
        approved: <Badge variant="outline" className="bg-emerald-500/15 text-emerald-400 border-emerald-500/30">{t("uploads.status.approved")}</Badge>,
        rejected: <Badge variant="outline" className="bg-red-500/15 text-red-400 border-red-500/30">{t("uploads.status.rejected")}</Badge>,
    };

    return (
        <>
            <Sheet open={open} onOpenChange={onOpenChange}>
                <SheetContent side="right" className="w-full sm:max-w-lg flex flex-col">
                    <SheetHeader>
                        <div className="flex items-center gap-2">
                            {statusBadge[request.status]}
                        </div>
                        {isEditingTitle ? (
                            <div className="flex items-center gap-2">
                                {/* Radix requires a title for a11y; keep one mounted while editing. */}
                                <SheetTitle className="sr-only">{t("requestSheet.renameTitle", { title: request.title })}</SheetTitle>
                                <Input
                                    value={titleDraft}
                                    onChange={(e) => setTitleDraft(e.target.value)}
                                    onKeyDown={(e) => {
                                        if (e.key === "Enter") { e.preventDefault(); handleSaveTitle(); }
                                        if (e.key === "Escape") { e.preventDefault(); setIsEditingTitle(false); }
                                    }}
                                    autoFocus
                                    maxLength={200}
                                    disabled={isRenaming}
                                    aria-label={t("requestSheet.fileTitle")}
                                    dir="auto"
                                    className="h-9 text-base"
                                />
                                <Button
                                    size="icon"
                                    className="h-9 w-9 shrink-0 bg-green-600 hover:bg-green-700"
                                    onClick={handleSaveTitle}
                                    disabled={isRenaming || !titleDraft.trim()}
                                    aria-label={t("requestSheet.saveTitle")}
                                >
                                    <Check className="h-4 w-4" />
                                </Button>
                                <Button
                                    size="icon"
                                    variant="ghost"
                                    className="h-9 w-9 shrink-0"
                                    onClick={() => setIsEditingTitle(false)}
                                    disabled={isRenaming}
                                    aria-label={t("requestSheet.cancelRename")}
                                >
                                    <X className="h-4 w-4" />
                                </Button>
                            </div>
                        ) : (
                            <div className="flex items-start gap-2">
                                <SheetTitle className="text-lg flex-1 break-words">{request.title}</SheetTitle>
                                {onRename && (
                                    <Button
                                        size="icon"
                                        variant="ghost"
                                        className="h-7 w-7 shrink-0 text-muted-foreground hover:text-foreground"
                                        onClick={startEditingTitle}
                                        aria-label={t("requestSheet.rename")}
                                        title={t("requestSheet.rename")}
                                    >
                                        <Pencil className="h-3.5 w-3.5" />
                                    </Button>
                                )}
                            </div>
                        )}
                        <SheetDescription>
                            {t("requestSheet.requestId")} <span dir="ltr">{request.id}</span>
                        </SheetDescription>
                    </SheetHeader>

                    {/* Scrollable content */}
                    <div className="flex-1 overflow-y-auto py-4 space-y-6">
                        {/* Metadata */}
                        <div className="space-y-4">
                            <div className="grid grid-cols-2 gap-4 text-sm">
                                <div className="flex items-center gap-2 text-muted-foreground">
                                    <Tag className="h-4 w-4" />
                                    <span>{t("courses.filters.type")}</span>
                                </div>
                                <div className="font-medium">{materialTypeLabel(request.type)}</div>

                                <div className="flex items-center gap-2 text-muted-foreground">
                                    <BookOpen className="h-4 w-4" />
                                    <span>{t("courses.filters.course")}</span>
                                </div>
                                <div className="font-medium" dir="auto">{request.courseName ? pick(request.courseName, request.courseNameHe, request.courseNameAr) : request.courseId}</div>

                                <div className="flex items-center gap-2 text-muted-foreground">
                                    <User className="h-4 w-4" />
                                    <span>{t("courses.filters.lecturer")}</span>
                                </div>
                                <div className="font-medium" dir="auto">{request.lecturerName ? pick(request.lecturerName, request.lecturerNameHe, request.lecturerNameAr) : t("course.list.unknownLecturer")}</div>

                                <div className="flex items-center gap-2 text-muted-foreground">
                                    <User className="h-4 w-4" />
                                    <span>{t("requestSheet.submittedBy")}</span>
                                </div>
                                <div className="font-medium" dir="auto">{request.uploaderName || request.userId}</div>

                                <div className="flex items-center gap-2 text-muted-foreground">
                                    <Calendar className="h-4 w-4" />
                                    <span>{t("requestSheet.submitted")}</span>
                                </div>
                                <div className="font-medium">{safeFormat(request.createdAt, "PPp", dateLocale)}</div>
                            </div>
                        </div>

                        <Separator />

                        {/* Notes */}
                        {request.notes && (
                            <>
                                <div className="space-y-2">
                                    <h4 className="text-sm font-medium">{t("requestSheet.notes")}</h4>
                                    <p className="text-sm text-muted-foreground bg-muted/50 p-3 rounded-lg" dir="auto">
                                        {request.notes}
                                    </p>
                                </div>
                                <Separator />
                            </>
                        )}

                        {/* File Preview */}
                        <div className="space-y-2">
                            <div className="flex items-center justify-between">
                                <h4 className="text-sm font-medium">{t("requestSheet.preview")}</h4>
                                {previewData?.url && (
                                    <Button
                                        variant="ghost"
                                        size="sm"
                                        className="h-7 gap-1.5 text-xs text-blue-400 hover:text-blue-300 hover:bg-blue-500/10"
                                        onClick={handleFullscreenOpen}
                                    >
                                        <Maximize2 className="h-3.5 w-3.5" />
                                        {t("requestSheet.fullScreen")}
                                    </Button>
                                )}
                            </div>
                            {isLoadingPreview ? (
                                <div className="border-2 rounded-lg p-8 flex flex-col items-center justify-center text-muted-foreground animate-pulse">
                                    <p className="text-sm">{t("requestSheet.fetching")}</p>
                                </div>
                            ) : previewData?.url ? (
                                <div
                                    className="border-2 rounded-lg bg-black/20 flex flex-col items-center justify-center overflow-auto max-h-[400px] p-4 cursor-pointer hover:border-blue-500/40 transition-colors"
                                    onClick={handleFullscreenOpen}
                                    title={t("requestSheet.clickFullScreen")}
                                >
                                    <Document
                                        file={previewData.url}
                                        options={PDF_OPTIONS}
                                        loading={<p className="text-sm text-muted-foreground py-4">{t("files.viewer.loadingPdf")}</p>}
                                        error={<p className="text-sm text-red-400 py-4">{t("requestSheet.previewFailed")}</p>}
                                    >
                                        <Page
                                            pageNumber={1}
                                            width={400}
                                            renderTextLayer={false}
                                            renderAnnotationLayer={false}
                                            loading={<p className="text-sm text-muted-foreground py-4">{t("requestSheet.rendering")}</p>}
                                            className="shadow-xl"
                                        />
                                    </Document>
                                </div>
                            ) : (
                                <div className="border-2 border-dashed rounded-lg p-8 flex flex-col items-center justify-center text-muted-foreground">
                                    <FileText className="h-12 w-12 mb-2" />
                                    <p className="text-sm">{t("requestSheet.noPreview")}</p>
                                </div>
                            )}
                        </div>

                        {/* Duplicate Warning (Collapsible) */}
                        {isPending && (
                            <Collapsible open={duplicateWarningOpen} onOpenChange={setDuplicateWarningOpen}>
                                <CollapsibleTrigger asChild>
                                    <Button variant="ghost" className="w-full justify-start gap-2 text-amber-400 hover:text-amber-300 hover:bg-amber-500/10">
                                        <AlertTriangle className="h-4 w-4" />
                                        <span className="text-sm">{t("requestSheet.duplicate.title")}</span>
                                    </Button>
                                </CollapsibleTrigger>
                                <CollapsibleContent className="mt-2">
                                    <div className="bg-amber-500/10 border border-amber-500/20 rounded-lg p-3 text-sm text-amber-300">
                                        <p className="font-medium mb-1">{t("requestSheet.duplicate.detected")}</p>
                                        <p className="text-amber-400">
                                            {t("requestSheet.duplicate.body")}
                                        </p>
                                    </div>
                                </CollapsibleContent>
                            </Collapsible>
                        )}

                        {/* Rejection details (if rejected) */}
                        {request.status === "rejected" && request.rejectionReason && (
                            <div className="bg-red-500/10 border border-red-500/20 rounded-lg p-3 space-y-1">
                                <p className="text-sm font-medium text-red-300">{t("requestSheet.rejectionReason")}</p>
                                <p className="text-sm text-red-400">{rejectReasonLabel(request.rejectionReason)}</p>
                                {request.rejectionNote && (
                                    <p className="text-sm text-red-400/80 mt-2" dir="auto">{request.rejectionNote}</p>
                                )}
                            </div>
                        )}

                        {/* Approval details (if approved) */}
                        {request.status === "approved" && (
                            <div className="bg-emerald-500/10 border border-emerald-500/20 rounded-lg p-3 space-y-1">
                                <p className="text-sm font-medium text-emerald-300">{t("uploads.status.approved")}</p>
                                {!!request.pointsAwarded && (
                                    <p className="text-sm text-emerald-400">{t("requestSheet.pointsAwarded", { count: request.pointsAwarded })}</p>
                                )}
                                {request.reviewedAt && (
                                    <p className="text-sm text-emerald-400/80">{t("requestSheet.reviewedOn", { date: safeFormat(request.reviewedAt, "PPp", dateLocale) })}</p>
                                )}
                            </div>
                        )}
                    </div>

                    {/* Sticky action buttons */}
                    {isPending && (
                        <div className="border-t pt-4 flex gap-2">
                            <Button
                                className="flex-1 gap-1.5 bg-green-600 hover:bg-green-700"
                                onClick={handleApprove}
                                disabled={isApproving || isRejecting}
                            >
                                <CheckCircle2 className="h-4 w-4" />
                                {isApproving ? t("requestSheet.approving") : t("requestSheet.approve")}
                            </Button>
                            <Button
                                variant="destructive"
                                className="flex-1 gap-1.5"
                                onClick={() => setRejectDialogOpen(true)}
                                disabled={isApproving || isRejecting}
                            >
                                <XCircle className="h-4 w-4" />
                                {t("rejectDialog.reject")}
                            </Button>
                        </div>
                    )}
                </SheetContent>
            </Sheet>

            {/* Fullscreen PDF Preview */}
            {previewData?.url && (
                <Dialog open={fullscreenOpen} onOpenChange={setFullscreenOpen}>
                    <DialogContent
                        aria-describedby={undefined}
                        className="max-w-[95vw] w-[95vw] h-[95vh] p-0 flex flex-col bg-[#1a1a2e] border-border/50"
                    >
                        <DialogTitle className="sr-only">
                            {t("requestSheet.fullscreenTitle", { title: request.title })}
                        </DialogTitle>
                        {/* Toolbar */}
                        <div className="flex items-center justify-between px-4 py-2.5 border-b border-border bg-foreground/5 shrink-0">
                            <div className="flex items-center gap-3">
                                <FileText className="h-4 w-4 text-muted-foreground" />
                                <span className="text-sm font-medium text-foreground/80 truncate max-w-[300px]">
                                    {request.title}
                                </span>
                            </div>

                            <div className="flex items-center gap-1 pe-8">
                                {/* Page navigation */}
                                <button
                                    onClick={() => setPageNumber(p => Math.max(1, p - 1))}
                                    disabled={pageNumber <= 1}
                                    aria-label={t("files.viewer.prevPage")}
                                    className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-foreground/10 disabled:opacity-30 disabled:cursor-not-allowed transition-all"
                                >
                                    <ChevronLeft className="h-4 w-4" />
                                </button>
                                <span dir="ltr" className="text-[13px] text-foreground/60 min-w-[80px] text-center tabular-nums">
                                    {t("files.viewer.pageOf", { page: pageNumber, total: numPages ?? "—" })}
                                </span>
                                <button
                                    onClick={() => setPageNumber(p => Math.min(numPages ?? 1, p + 1))}
                                    disabled={pageNumber >= (numPages ?? 1)}
                                    aria-label={t("files.viewer.nextPage")}
                                    className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-foreground/10 disabled:opacity-30 disabled:cursor-not-allowed transition-all"
                                >
                                    <ChevronRight className="h-4 w-4" />
                                </button>

                                <div className="w-px h-4 bg-foreground/10 mx-1" />

                                {/* Zoom */}
                                <button
                                    onClick={() => setScale(s => Math.max(0.5, +(s - 0.2).toFixed(1)))}
                                    disabled={scale <= 0.5}
                                    aria-label={t("files.viewer.zoomOut")}
                                    className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-foreground/10 disabled:opacity-30 disabled:cursor-not-allowed transition-all"
                                >
                                    <ZoomOut className="h-4 w-4" />
                                </button>
                                <span className="text-[13px] text-foreground/60 min-w-[44px] text-center tabular-nums">
                                    {new Intl.NumberFormat(i18n.language, { style: "percent" }).format(scale)}
                                </span>
                                <button
                                    onClick={() => setScale(s => Math.min(2.5, +(s + 0.2).toFixed(1)))}
                                    disabled={scale >= 2.5}
                                    aria-label={t("files.viewer.zoomIn")}
                                    className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-foreground/10 disabled:opacity-30 disabled:cursor-not-allowed transition-all"
                                >
                                    <ZoomIn className="h-4 w-4" />
                                </button>

                                <div className="w-px h-4 bg-foreground/10 mx-1" />

                                {/* Rotate */}
                                <button
                                    onClick={() => setRotation(r => (r + 90) % 360)}
                                    aria-label={t("files.viewer.rotate")}
                                    className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-foreground/10 transition-all"
                                >
                                    <RotateCw className="h-4 w-4" />
                                </button>
                            </div>
                        </div>

                        {/* PDF canvas */}
                        <div className="flex-1 overflow-auto flex justify-center py-6 px-4">
                            <Document
                                file={previewData.url}
                                options={PDF_OPTIONS}
                                onLoadSuccess={({ numPages: n }) => { setNumPages(n); }}
                                loading={
                                    <div className="flex items-center gap-3 text-muted-foreground mt-20">
                                        <span className="text-[14px]">{t("files.viewer.loadingPdf")}</span>
                                    </div>
                                }
                                error={
                                    <div className="flex flex-col items-center gap-2 text-red-400 mt-20">
                                        <FileText className="h-8 w-8" />
                                        <p className="text-sm">{t("requestSheet.pdfFailed")}</p>
                                    </div>
                                }
                            >
                                <Page
                                    pageNumber={pageNumber}
                                    scale={scale}
                                    rotate={rotation}
                                    renderTextLayer={true}
                                    renderAnnotationLayer={true}
                                    className="shadow-2xl shadow-black/50 rounded-sm"
                                    loading={
                                        <div className="flex items-center justify-center h-96 w-full">
                                            <span className="text-sm text-muted-foreground">{t("requestSheet.rendering")}</span>
                                        </div>
                                    }
                                />
                            </Document>
                        </div>
                    </DialogContent>
                </Dialog>
            )}

            <RejectDialog
                open={rejectDialogOpen}
                onOpenChange={setRejectDialogOpen}
                onConfirm={handleReject}
                isPending={isRejecting}
            />
        </>
    );
}
