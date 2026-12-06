import { useState } from "react";
import {
    FileText, Search, AlertCircle, CheckCircle, Clock,
    XCircle, ChevronLeft, Zap, Loader2, Plus, Trash2
} from "lucide-react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { useMyRequests, useWithdrawRequest } from "@/features/files/hooks/useRequests";
import RequestFileModal from "@/features/admin/components/RequestFileModal";
import { useTranslation } from "react-i18next";
import { useDateLocale, safeDistanceToNow } from "@/i18n/dateLocale";
import type { FileRequest } from "@/types/domain";
import { toast } from "sonner";
import { useLocalizedName } from "@/i18n/catalogName";

export default function UserUploads() {
    const { t } = useTranslation();
    const { pick } = useLocalizedName();
    const locale = useDateLocale();
    const [isRequestOpen, setIsRequestOpen] = useState(false);
    const [searchQuery, setSearchQuery] = useState("");
    const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

    // Backend extracts user identity from the JWT cookie — no userId param needed
    const { data: userRequests, isLoading, isError } = useMyRequests();
    const { mutate: withdrawRequest, isPending: isDeleting } = useWithdrawRequest();

    // Normalize status to lowercase to survive the backend UPPERCASE → lowercase migration
    const normalizeStatus = (status: string) => status.toLowerCase();

    const getStatusIcon = (status: string) => {
        switch (normalizeStatus(status)) {
            case "approved": return <CheckCircle className="h-3.5 w-3.5 text-emerald-400" />;
            case "rejected": return <XCircle className="h-3.5 w-3.5 text-red-400" />;
            default: return <Clock className="h-3.5 w-3.5 text-amber-400" />;
        }
    };

    const getStatusBg = (status: string) => {
        switch (normalizeStatus(status)) {
            case "approved": return "bg-emerald-500/15 text-emerald-400 border-emerald-500/20";
            case "rejected": return "bg-red-500/15 text-red-400 border-red-500/20";
            default: return "bg-amber-500/15 text-amber-400 border-amber-500/20";
        }
    };

    const handleDelete = (request: FileRequest) => {
        // userId is NOT sent — backend validates ownership via JWT
        withdrawRequest(
            { requestId: request.id },
            {
                onSuccess: () => {
                    setDeleteConfirmId(null);
                    toast.success(t("uploads.removed", { title: request.title }));
                },
                onError: () => {
                    toast.error(t("uploads.removeFailed"));
                },
            }
        );
    };

    if (isLoading) {
        return (
            <div className="h-[50vh] flex items-center justify-center">
                <Loader2 className="h-8 w-8 animate-spin text-blue-400" />
            </div>
        );
    }

    if (isError || !userRequests) {
        return (
            <div className="h-[50vh] flex flex-col items-center justify-center">
                <div className="glass-card p-8 text-center">
                    <AlertCircle className="h-8 w-8 text-red-400 mx-auto mb-3" />
                    <p className="text-foreground/60 mb-3">{t("uploads.loadError")}</p>
                    <Button variant="link" onClick={() => window.location.reload()} className="text-blue-400">
                        {t("common.retry")}
                    </Button>
                </div>
            </div>
        );
    }

    // Search across title, course name (with UUID fallback), and lecturer name
    const filteredRequests = searchQuery.trim()
        ? userRequests.filter((r) => {
            const q = searchQuery.toLowerCase();
            return (
                r.title.toLowerCase().includes(q) ||
                [r.courseName, r.courseNameHe, r.courseNameAr, r.courseId].some((n) => n?.toLowerCase().includes(q)) ||
                [r.lecturerName, r.lecturerNameHe, r.lecturerNameAr].some((n) => n?.toLowerCase().includes(q))
            );
        })
        : userRequests;

    // Backend field name is points_awarded (snake_case) — standardized in the backend audit
    const totalPoints = userRequests.reduce(
        (acc, curr) => acc + (curr.pointsAwarded ?? 0),
        0
    );

    return (
        <div className="animate-fade-in space-y-8">

            {/* Header */}
            <div className="space-y-4">
                <Link
                    to="/"
                    className="text-muted-foreground hover:text-foreground/70 flex items-center gap-2 text-[13px] w-fit transition-colors"
                >
                    <ChevronLeft className="h-3.5 w-3.5" />
                    {t("uploads.backToDashboard")}
                </Link>
                <div className="flex items-center justify-between">
                    <div>
                        <h1 className="text-[32px] font-display font-bold text-foreground tracking-[-0.03em]">
                            {t("uploads.title")}
                        </h1>
                        <p className="text-muted-foreground mt-1 text-[14px]">
                            {t("uploads.subtitle")}
                        </p>
                    </div>
                    <button
                        onClick={() => setIsRequestOpen(true)}
                        className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-foreground text-[13px] font-display font-semibold transition-all"
                        aria-label={t("uploads.submitAria")}
                    >
                        <Plus className="h-4 w-4" />
                        {t("uploads.submit")}
                    </button>
                </div>
                <RequestFileModal open={isRequestOpen} onOpenChange={setIsRequestOpen} />
            </div>

            {/* Impact Summary Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {/* Total Points */}
                <div className="liquid-glass rounded-2xl p-5 border-blue-500/20 shadow-lg shadow-blue-500/5">
                    <div className="flex items-center justify-between mb-3">
                        <span className="text-[12px] text-blue-300 font-medium">{t("uploads.score")}</span>
                        <Zap className="h-4 w-4 text-blue-400" />
                    </div>
                    <div className="text-[28px] font-display font-bold text-foreground">{totalPoints}</div>
                    <p className="text-[11px] text-muted-foreground/70 mt-0.5">{t("uploads.scoreHint")}</p>
                </div>

                {/* Status breakdown — normalizeStatus guards against uppercase from backend */}
                {[
                    { label: t("uploads.status.approved"), status: "approved", icon: CheckCircle, iconColor: "text-emerald-400" },
                    { label: t("uploads.status.pendingReview"), status: "pending", icon: Clock, iconColor: "text-amber-400" },
                    { label: t("uploads.status.rejected"), status: "rejected", icon: XCircle, iconColor: "text-red-400" },
                ].map(({ label, status, icon: Icon, iconColor }) => (
                    <div key={status} className="liquid-glass rounded-2xl p-5">
                        <div className="flex items-center justify-between mb-3">
                            <span className="text-[12px] text-muted-foreground font-medium">{label}</span>
                            <Icon className={`h-4 w-4 ${iconColor}`} />
                        </div>
                        <div className="text-[28px] font-display font-bold text-foreground">
                            {userRequests.filter((r) => normalizeStatus(r.status) === status).length}
                        </div>
                    </div>
                ))}
            </div>

            {/* Search */}
            <div className="flex items-center gap-3">
                <div className="relative flex-1 max-w-sm">
                    <Search className="absolute start-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground/50" />
                    <input
                        placeholder={t("uploads.searchPlaceholder")}
                        aria-label={t("uploads.searchPlaceholder")}
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        className="w-full h-10 rounded-xl liquid-glass-subtle ps-10 pe-4 text-[14px] text-foreground placeholder:text-muted-foreground/50 outline-none focus:border-blue-500/40 transition-colors"
                    />
                </div>
            </div>

            {/* List */}
            <div className="liquid-glass rounded-2xl overflow-hidden">
                {filteredRequests.length === 0 ? (
                    <div className="text-center py-16 text-muted-foreground/50">
                        <FileText className="mx-auto h-10 w-10 opacity-30 mb-3" />
                        <p className="text-[14px]">
                            {searchQuery.trim() ? t("uploads.noMatch") : t("uploads.none")}
                        </p>
                    </div>
                ) : (
                    <div className="divide-y divide-border">
                        {filteredRequests.map((file) => {
                            const status = normalizeStatus(file.status);
                            return (
                                <div
                                    key={file.id}
                                    className="flex items-center justify-between px-6 py-5 hover:bg-foreground/5 transition-colors gap-4"
                                >
                                    {/* Left: icon + info */}
                                    <div className="flex items-start gap-4">
                                        <div className="mt-0.5 w-10 h-10 rounded-xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center shrink-0">
                                            <FileText className="h-4.5 w-4.5 text-blue-400" />
                                        </div>
                                        <div className="space-y-1.5 min-w-0">
                                            {/* Title + status badge + points badge */}
                                            <div className="flex items-center gap-2 flex-wrap">
                                                <span dir="auto" className="font-display font-semibold text-foreground text-[14px]">
                                                    {file.title}
                                                </span>
                                                <span className={`inline-flex items-center gap-1.5 text-[11px] font-medium px-2 py-0.5 rounded-md border ${getStatusBg(status)}`}>
                                                    {getStatusIcon(status)}
                                                    <span>{t(`uploads.status.${status}`, { defaultValue: status })}</span>
                                                </span>
                                                {/* Points badge — only shown when approved and points exist */}
                                                {status === "approved" && file.pointsAwarded ? (
                                                    <span className="inline-flex items-center gap-1 text-[11px] text-blue-400 px-2 py-0.5 rounded-md bg-blue-500/10 border border-blue-500/20">
                                                        <Zap className="h-3 w-3" />
                                                        {t("uploads.points", { count: file.pointsAwarded })}
                                                    </span>
                                                ) : null}
                                            </div>

                                            {/* Subtitle: course name (falls back to ID if backend hasn't enriched yet) + timestamp */}
                                            <p className="text-[12px] text-muted-foreground/70">
                                                <span dir="auto">{file.courseName ? pick(file.courseName, file.courseNameHe, file.courseNameAr) : file.courseId}</span>
                                                {" • "}
                                                {safeDistanceToNow(file.createdAt, locale)}
                                            </p>

                                            {/* Rejection reason — backend field is admin_note */}
                                            {status === "rejected" && file.adminNote && (
                                                <div className="flex items-center gap-2 text-[12px] text-red-400 bg-red-500/10 px-3 py-1.5 rounded-lg border border-red-500/15 w-fit mt-1">
                                                    <AlertCircle className="h-3 w-3 shrink-0" />
                                                    <span dir="auto">{file.adminNote}</span>
                                                </div>
                                            )}
                                        </div>
                                    </div>

                                    {/* Right: action */}
                                    <div className="shrink-0">
                                        {status === "rejected" ? (
                                            deleteConfirmId === file.id ? (
                                                <div className="flex items-center gap-2">
                                                    <button
                                                        onClick={() => handleDelete(file)}
                                                        disabled={isDeleting}
                                                        className="text-[12px] px-3 py-1.5 rounded-lg border border-red-500/30 text-red-400 bg-red-500/10 hover:bg-red-500/20 transition-colors flex items-center gap-1.5"
                                                    >
                                                        {isDeleting
                                                            ? <Loader2 className="h-3 w-3 animate-spin" />
                                                            : <Trash2 className="h-3 w-3" />
                                                        }
                                                        {t("common.confirm")}
                                                    </button>
                                                    <button
                                                        onClick={() => setDeleteConfirmId(null)}
                                                        className="text-[12px] px-3 py-1.5 rounded-lg border border-border text-muted-foreground hover:text-foreground/80 transition-colors"
                                                    >
                                                        {t("common.cancel")}
                                                    </button>
                                                </div>
                                            ) : (
                                                <button
                                                    onClick={() => setDeleteConfirmId(file.id)}
                                                    className="text-[12px] px-3 py-1.5 rounded-lg border border-red-500/20 text-red-400 hover:bg-red-500/10 transition-colors"
                                                >
                                                    {t("common.delete")}
                                                </button>
                                            )
                                        ) : status === "approved" && file.materialId ? (
                                            // materialId is the UUID of the approved Material row
                                            // backend must return this on the enriched FileRequest response
                                            <Link
                                                to={`/courses/${file.courseId}/files/${file.materialId}`}
                                                className="text-[12px] px-3 py-1.5 rounded-lg border border-border/50 text-muted-foreground hover:text-foreground/80 hover:bg-foreground/5 transition-colors"
                                            >
                                                {t("common.view")}
                                            </Link>
                                        ) : (
                                            <span className="text-[12px] px-3 py-1.5 rounded-lg border border-border text-muted-foreground/30 cursor-not-allowed">
                                                {status === "pending" ? t("uploads.status.pending") : t("common.view")}
                                            </span>
                                        )}
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>
        </div>
    );
}