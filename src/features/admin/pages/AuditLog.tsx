/**
 * AuditLog Page — redesigned
 *
 * Timeline-style activity feed showing every admin action with
 * human-readable descriptions instead of raw IDs.
 */

import { useState, useMemo } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { safeFormat, safeDistanceToNow, useDateLocale } from "@/i18n/dateLocale";
import {
    FileSearch, Search, Filter, CheckCircle2, XCircle, Undo2,
    Pencil, Trash2, Settings2, ShieldCheck, Sparkles, Ban, Flag,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import {
    Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { useAuditLogs } from "@/features/admin/hooks/useAudit";
import type { AuditLogEntry } from "@/types/domain";

/* ------------------------------------------------------------------ */
/* Action config                                                       */
/* ------------------------------------------------------------------ */

const actionConfig: Record<string, {
    icon: typeof CheckCircle2;
    color: string;       // tailwind text color
    bgColor: string;     // tailwind bg color for icon circle
    badgeVariant: "default" | "secondary" | "destructive" | "outline";
}> = {
    approve:      { icon: CheckCircle2, color: "text-emerald-400", bgColor: "bg-emerald-500/15", badgeVariant: "default" },
    reject:       { icon: XCircle,      color: "text-red-400",     bgColor: "bg-red-500/15",     badgeVariant: "destructive" },
    bulk_approve: { icon: CheckCircle2, color: "text-emerald-400", bgColor: "bg-emerald-500/15", badgeVariant: "default" },
    bulk_reject:  { icon: XCircle,      color: "text-red-400",     bgColor: "bg-red-500/15",     badgeVariant: "destructive" },
    withdraw:     { icon: Undo2,        color: "text-amber-400",   bgColor: "bg-amber-500/15",   badgeVariant: "secondary" },
    undo_approve: { icon: Undo2,        color: "text-slate-400",   bgColor: "bg-slate-500/15",   badgeVariant: "outline" },
    undo_reject:  { icon: Undo2,        color: "text-slate-400",   bgColor: "bg-slate-500/15",   badgeVariant: "outline" },
    rename:       { icon: Pencil,       color: "text-blue-400",    bgColor: "bg-blue-500/15",    badgeVariant: "secondary" },
    Update:       { icon: Settings2,    color: "text-blue-400",    bgColor: "bg-blue-500/15",    badgeVariant: "secondary" },
    Delete:       { icon: Trash2,       color: "text-red-400",     bgColor: "bg-red-500/15",     badgeVariant: "destructive" },
    grant_subscription:  { icon: Sparkles, color: "text-violet-400", bgColor: "bg-violet-500/15", badgeVariant: "secondary" },
    revoke_subscription: { icon: Ban,      color: "text-slate-400",  bgColor: "bg-slate-500/15",  badgeVariant: "outline" },
    resolve_report:      { icon: Flag,     color: "text-emerald-400", bgColor: "bg-emerald-500/15", badgeVariant: "default" },
    dismiss_report:      { icon: Flag,     color: "text-slate-400",  bgColor: "bg-slate-500/15",  badgeVariant: "outline" },
};

const fallbackConfig = { icon: ShieldCheck, color: "text-muted-foreground", bgColor: "bg-muted/50", badgeVariant: "outline" as const };

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

/** Build a human-readable sentence from a log entry. */
/** Localized label for an action (falls back to the raw action name). */
function actionLabel(t: TFunction, action: string): string {
    return t(`audit.actions.${action}`, { defaultValue: t("audit.actions.fallback") });
}

function buildDescription(t: TFunction, log: AuditLogEntry): string {
    const meta = log.metaData ?? {};
    const target = meta.targetName ?? t("audit.aFile");
    const actor = log.actorName ?? t("audit.anAdmin");
    const reason = meta.reason || meta.note;
    const opts = { actor, target, reason, from: meta.from, to: meta.to };

    switch (log.action) {
        case "reject":
            return reason ? t("audit.desc.rejectReason", opts) : t("audit.desc.reject", opts);
        case "rename":
            return meta.from && meta.to ? t("audit.desc.renameFromTo", opts) : t("audit.desc.rename", opts);
        case "approve":
        case "bulk_approve":
        case "bulk_reject":
        case "withdraw":
        case "undo_approve":
        case "undo_reject":
        case "Update":
        case "Delete":
        case "resolve_report":
        case "dismiss_report":
            return t(`audit.desc.${log.action}`, opts);
        case "grant_subscription":
        case "revoke_subscription":
            return t(`audit.desc.${log.action}`, { ...opts, target: meta.targetName ?? t("audit.aUser") });
        default:
            return t("audit.desc.other", { ...opts, action: log.action });
    }
}

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */

export default function AuditLog() {
    const { t } = useTranslation();
    const dateLocale = useDateLocale();
    const [searchQuery, setSearchQuery] = useState("");
    const [actionFilter, setActionFilter] = useState<string>("all");
    const { data: logs, isLoading, error } = useAuditLogs();

    const filtered = useMemo(() => {
        if (!logs) return [];
        return logs.filter(log => {
            if (actionFilter !== "all" && log.action !== actionFilter) return false;
            if (searchQuery) {
                const q = searchQuery.toLowerCase();
                const description = buildDescription(t, log).toLowerCase();
                const actorName = log.actorName?.toLowerCase() || "";
                return description.includes(q) || actorName.includes(q);
            }
            return true;
        });
    }, [logs, searchQuery, actionFilter, t]);

    return (
        <div className="animate-fade-in pb-20">
            {/* Header */}
            <div className="py-4 mb-6">
                <div className="flex items-center gap-3 mb-1">
                    <FileSearch className="h-5 w-5 text-blue-400" />
                    <h1 className="text-[28px] font-display font-bold text-foreground tracking-[-0.03em]">
                        {t("audit.title")}
                    </h1>
                </div>
                <p className="text-[13px] text-muted-foreground ms-8">
                    {t("audit.subtitle")}
                </p>
            </div>

            {/* Filters */}
            <div className="flex flex-col sm:flex-row gap-3 mb-5">
                <div className="relative flex-1">
                    <Search className="absolute start-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground/40 pointer-events-none" />
                    <Input
                        placeholder={t("audit.search")}
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        className="ps-9"
                    />
                </div>
                <div className="w-full sm:w-48">
                    <Select value={actionFilter} onValueChange={setActionFilter}>
                        <SelectTrigger>
                            <Filter className="w-4 h-4 me-2 text-muted-foreground" />
                            <SelectValue placeholder={t("audit.allActions")} />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="all">{t("audit.allActions")}</SelectItem>
                            {Object.keys(actionConfig).map((key) => (
                                <SelectItem key={key} value={key}>
                                    {actionLabel(t, key)}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </div>
            </div>

            {/* Content */}
            {isLoading ? (
                <div className="space-y-3">
                    {[1, 2, 3, 4, 5].map(i => (
                        <div key={i} className="liquid-glass-subtle rounded-xl px-4 py-4 flex gap-4 items-start">
                            <Skeleton className="h-9 w-9 rounded-full shrink-0" />
                            <div className="flex-1 space-y-2">
                                <Skeleton className="h-4 w-3/4" />
                                <Skeleton className="h-3 w-1/3" />
                            </div>
                        </div>
                    ))}
                </div>
            ) : error ? (
                <div className="text-center py-16 text-muted-foreground text-[14px]">
                    {t("audit.loadFailed")}
                </div>
            ) : filtered.length === 0 ? (
                <div className="text-center py-16">
                    <FileSearch className="h-10 w-10 mx-auto text-muted-foreground/30 mb-3" />
                    <p className="text-[14px] text-muted-foreground">
                        {logs && logs.length > 0
                            ? t("audit.noMatch")
                            : t("audit.empty")}
                    </p>
                </div>
            ) : (
                <div className="space-y-2">
                    {filtered.map((log) => {
                        const config = actionConfig[log.action] ?? fallbackConfig;
                        const Icon = config.icon;
                        const description = buildDescription(t, log);
                        const meta = log.metaData ?? {};

                        return (
                            <div
                                key={log.id}
                                className="liquid-glass-subtle rounded-xl overflow-hidden"
                            >
                                <div className="flex items-start gap-3.5 px-4 py-3.5">
                                    {/* Icon */}
                                    <div className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 mt-0.5 ${config.bgColor}`}>
                                        <Icon className={`h-4 w-4 ${config.color}`} />
                                    </div>

                                    {/* Description */}
                                    <div className="flex-1 min-w-0">
                                        <p className="text-[13px] text-foreground leading-relaxed">
                                            {description}
                                        </p>
                                        {/* Extra detail chips */}
                                        {(meta.courseName || meta.lecturerName || meta.filename || meta.pointsAwarded) && (
                                            <div className="flex flex-wrap gap-1.5 mt-1.5">
                                                {meta.courseName && (
                                                    <span className="text-[11px] text-muted-foreground bg-foreground/5 px-2 py-0.5 rounded-md">
                                                        {meta.courseName}
                                                    </span>
                                                )}
                                                {meta.lecturerName && (
                                                    <span className="text-[11px] text-muted-foreground bg-foreground/5 px-2 py-0.5 rounded-md">
                                                        {meta.lecturerName}
                                                    </span>
                                                )}
                                                {meta.filename && (
                                                    <span className="text-[11px] text-muted-foreground bg-foreground/5 px-2 py-0.5 rounded-md font-mono">
                                                        {meta.filename}
                                                    </span>
                                                )}
                                                {meta.pointsAwarded && (
                                                    <span className="text-[11px] text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-md">
                                                        {t("audit.xp", { count: Number(meta.pointsAwarded) })}
                                                    </span>
                                                )}
                                            </div>
                                        )}
                                    </div>

                                    {/* Right side: badge + time */}
                                    <div className="shrink-0 flex flex-col items-end gap-1.5">
                                        <Badge variant={config.badgeVariant} className="text-[10px]">
                                            {actionLabel(t, log.action)}
                                        </Badge>
                                        <span
                                            className="text-[11px] text-muted-foreground/60 whitespace-nowrap"
                                            title={safeFormat(log.timestamp, "PPpp", dateLocale)}
                                        >
                                            {safeDistanceToNow(log.timestamp, dateLocale)}
                                        </span>
                                    </div>
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}
        </div>
    );
}
