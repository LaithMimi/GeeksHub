/**
 * AuditLog Page — redesigned
 *
 * Timeline-style activity feed showing every admin action with
 * human-readable descriptions instead of raw IDs.
 */

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { safeFormat, safeDistanceToNow, useDateLocale } from "@/i18n/dateLocale";
import { ChevronLeft, ChevronRight, FileSearch, Search, Filter } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import {
    Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { useAuditLogsPage } from "@/features/admin/hooks/useAudit";
import { useDebounce } from "@/shared/hooks/useDebounce";
import { useClampToLastPage, useFilterKeyedPage } from "@/shared/hooks/useServerPaging";
import type { AuditAction } from "@/types/domain";
import { actionConfig, actionLabel, buildDescription, fallbackConfig } from "@/features/admin/lib/auditFormat";

const AUDIT_PAGE_SIZE = 25;

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */

export default function AuditLog() {
    const { t } = useTranslation();
    const dateLocale = useDateLocale();
    const [searchQuery, setSearchQuery] = useState("");
    const [actionFilter, setActionFilter] = useState<string>("all");
    const debouncedSearch = useDebounce(searchQuery.trim(), 300);
    const isFiltered = debouncedSearch !== "" || actionFilter !== "all";

    // A new search or action filter starts from the first page.
    const [pageIndex, setPageIndex] = useFilterKeyedPage(`${actionFilter}|${debouncedSearch}`);
    const { data: page, isLoading, isPlaceholderData, error } = useAuditLogsPage({
        page: pageIndex + 1,
        limit: AUDIT_PAGE_SIZE,
        search: debouncedSearch || undefined,
        action: actionFilter === "all" ? undefined : (actionFilter as AuditAction),
    });
    // New entries arriving can shift the list; never strand the user past the end.
    useClampToLastPage(page, isPlaceholderData, pageIndex, AUDIT_PAGE_SIZE, setPageIndex);

    const logs = page?.data ?? [];
    const pageCount = Math.max(1, Math.ceil((page?.total ?? 0) / AUDIT_PAGE_SIZE));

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
                    <Search className="absolute start-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground/70 pointer-events-none" />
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
            ) : logs.length === 0 ? (
                <div className="text-center py-16">
                    <FileSearch className="h-10 w-10 mx-auto text-muted-foreground/70 mb-3" />
                    <p className="text-[14px] text-muted-foreground">
                        {isFiltered ? t("audit.noMatch") : t("audit.empty")}
                    </p>
                </div>
            ) : (
                <div className="space-y-2">
                    {logs.map((log) => {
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
                                                    <span className="text-xs text-muted-foreground bg-foreground/5 px-2 py-0.5 rounded-md">
                                                        {meta.courseName}
                                                    </span>
                                                )}
                                                {meta.lecturerName && (
                                                    <span className="text-xs text-muted-foreground bg-foreground/5 px-2 py-0.5 rounded-md">
                                                        {meta.lecturerName}
                                                    </span>
                                                )}
                                                {meta.filename && (
                                                    <span className="text-xs text-muted-foreground bg-foreground/5 px-2 py-0.5 rounded-md font-mono">
                                                        {meta.filename}
                                                    </span>
                                                )}
                                                {meta.pointsAwarded && (
                                                    <span className="text-xs text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-md">
                                                        {t("audit.xp", { count: Number(meta.pointsAwarded) })}
                                                    </span>
                                                )}
                                            </div>
                                        )}
                                    </div>

                                    {/* Right side: badge + time */}
                                    <div className="shrink-0 flex flex-col items-end gap-1.5">
                                        <Badge variant={config.badgeVariant} className="text-xs">
                                            {actionLabel(t, log.action)}
                                        </Badge>
                                        <span
                                            className="text-xs text-muted-foreground whitespace-nowrap"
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

            {/* Pagination */}
            {!isLoading && !error && pageCount > 1 && (
                <div className="flex items-center justify-end gap-2 mt-5">
                    <span className="text-xs text-muted-foreground me-2">
                        {t("dataTable.page", { page: pageIndex + 1, pages: pageCount })}
                    </span>
                    <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setPageIndex(pageIndex - 1)}
                        disabled={pageIndex === 0}
                    >
                        <ChevronLeft className="h-4 w-4 rtl:rotate-180" />
                        {t("dataTable.previous")}
                    </Button>
                    <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setPageIndex(pageIndex + 1)}
                        disabled={pageIndex + 1 >= pageCount}
                    >
                        {t("dataTable.next")}
                        <ChevronRight className="h-4 w-4 rtl:rotate-180" />
                    </Button>
                </div>
            )}
        </div>
    );
}
