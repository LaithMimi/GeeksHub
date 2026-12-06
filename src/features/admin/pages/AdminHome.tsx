import { Link } from "react-router-dom";
import { ClipboardList, ArrowRight, LayoutDashboard, AlertTriangle, Flag } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useRequestStats } from "@/features/files/hooks/useRequests";
import { useUnstaffedCourses } from "@/features/directory/hooks/useDirectory";
import { useOpenReportCount } from "@/features/admin/hooks/useReports";
import { Trans, useTranslation } from "react-i18next";
import { useLocalizedName } from "@/i18n/catalogName";

export default function AdminHome() {
    const { t } = useTranslation();
    const { name: localName } = useLocalizedName();
    const { data: stats, isLoading, error } = useRequestStats();
    const { data: unstaffed = [] } = useUnstaffedCourses();
    const { data: openReports = 0 } = useOpenReportCount();

    return (
        <div className="animate-fade-in max-w-3xl mx-auto pb-20">
            {/* Header */}
            <div className="py-4 mb-8">
                <div className="flex items-center gap-3 mb-1">
                    <LayoutDashboard className="h-5 w-5 text-blue-400" />
                    <h1 className="text-[28px] font-display font-bold text-foreground tracking-[-0.03em]">
                        {t("adminHome.title")}
                    </h1>
                </div>
                <p className="text-[13px] text-muted-foreground ms-8">
                    {t("adminHome.subtitle")}
                </p>
            </div>

            {/* Needs attention: files students reported */}
            {openReports > 0 && (
                <div
                    role="alert"
                    className="mb-4 rounded-xl border border-amber-500/40 bg-amber-500/10 px-5 py-4"
                >
                    <div className="flex items-center gap-3">
                        <Flag className="h-5 w-5 text-amber-400 shrink-0" />
                        <div className="flex-1 min-w-0">
                            <p className="text-[14px] font-semibold text-foreground">
                                {t("adminHome.reports.title", { count: openReports })}
                            </p>
                            <p className="text-[12px] text-muted-foreground">
                                {t("adminHome.reports.body")}
                            </p>
                        </div>
                        <Button asChild size="sm" variant="outline" className="shrink-0">
                            <Link to="/admin/reports">{t("adminHome.reports.cta")}</Link>
                        </Button>
                    </div>
                </div>
            )}

            {/* Needs attention: courses with no lecturer can't receive uploads */}
            {unstaffed.length > 0 && (
                <div
                    role="alert"
                    className="mb-6 rounded-xl border border-amber-500/40 bg-amber-500/10 px-5 py-4"
                >
                    <div className="flex items-start gap-3">
                        <AlertTriangle className="h-5 w-5 text-amber-400 shrink-0 mt-0.5" />
                        <div className="flex-1 min-w-0">
                            <p className="text-[14px] font-semibold text-foreground">
                                {t("adminHome.unstaffed.title", { count: unstaffed.length })}
                            </p>
                            <p className="text-[12px] text-muted-foreground mb-2">
                                {t("adminHome.unstaffed.body")}
                            </p>
                            <ul className="text-[12px] text-muted-foreground space-y-0.5">
                                {unstaffed.slice(0, 5).map((c) => (
                                    <li key={c.id}>
                                        <span className="text-foreground" dir="auto">{localName(c)}</span> · <span dir="ltr">{c.code}</span>
                                    </li>
                                ))}
                                {unstaffed.length > 5 && <li>{t("adminHome.unstaffed.more", { count: unstaffed.length - 5 })}</li>}
                            </ul>
                        </div>
                        <Button asChild size="sm" variant="outline" className="shrink-0">
                            <Link to="/admin/courses">{t("adminHome.unstaffed.cta")}</Link>
                        </Button>
                    </div>
                </div>
            )}

            {/* KPI Card */}
            <div className="mb-6">
                <div className="liquid-glass-subtle rounded-xl px-5 py-4 flex items-center justify-between">
                    <div>
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-1">
                            {t("adminHome.pending")}
                        </p>
                        {isLoading ? (
                            <Skeleton className="h-8 w-16" />
                        ) : error ? (
                            <span className="text-destructive text-2xl font-bold">—</span>
                        ) : (
                            <div className="text-2xl font-bold text-foreground">{stats?.pending ?? 0}</div>
                        )}
                        <p className="text-[12px] text-muted-foreground/60 mt-0.5">{t("adminHome.awaiting")}</p>
                    </div>
                    <ClipboardList className="h-8 w-8 text-amber-400/60" />
                </div>
            </div>

            {/* Quick Actions */}
            <div className="liquid-glass-subtle rounded-xl px-5 py-4 mb-6">
                <p className="text-[14px] font-semibold text-foreground mb-1">{t("adminHome.quick.title")}</p>
                <p className="text-[12px] text-muted-foreground mb-4">{t("adminHome.quick.body")}</p>
                <Button asChild size="lg" className="gap-2">
                    <Link to="/admin/requests">
                        <ClipboardList className="h-4 w-4" />
                        {t("adminHome.quick.cta")}
                        {stats?.pending ? (
                            <span className="ms-1 bg-foreground/20 px-2 py-0.5 rounded-full text-xs">
                                {stats.pending}
                            </span>
                        ) : null}
                        <ArrowRight className="h-4 w-4 ms-1" />
                    </Link>
                </Button>
            </div>

            {/* Info Cards */}
            <div className="grid gap-4 md:grid-cols-2">
                <div className="liquid-glass-subtle rounded-xl px-5 py-4 border border-dashed border-border/60">
                    <p className="text-[14px] font-semibold text-foreground mb-3">{t("adminHome.shortcuts.title")}</p>
                    <div className="text-[13px] text-muted-foreground space-y-2">
                        <p><kbd className="px-2 py-1 bg-foreground/10 rounded text-xs">{t("adminHome.shortcuts.clickRow")}</kbd> → {t("adminHome.shortcuts.clickRowHint")}</p>
                        <p><kbd className="px-2 py-1 bg-foreground/10 rounded text-xs">{t("adminHome.shortcuts.checkbox")}</kbd> → {t("adminHome.shortcuts.checkboxHint")}</p>
                        <p className="text-muted-foreground/50">{t("adminHome.shortcuts.soon")}</p>
                    </div>
                </div>
                <div className="liquid-glass-subtle rounded-xl px-5 py-4 border border-dashed border-border/60">
                    <p className="text-[14px] font-semibold text-foreground mb-3">{t("adminHome.guidelines.title")}</p>
                    <div className="text-[13px] text-muted-foreground space-y-2">
                        <p>• <Trans i18nKey="adminHome.guidelines.approve" components={{ strong: <strong /> }} /></p>
                        <p>• <Trans i18nKey="adminHome.guidelines.reject" components={{ strong: <strong /> }} /></p>
                        <p>• {t("adminHome.guidelines.reason")}</p>
                    </div>
                </div>
            </div>
        </div>
    );
}
