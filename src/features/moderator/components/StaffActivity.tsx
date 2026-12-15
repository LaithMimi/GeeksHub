import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ArrowRight } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuditLogs } from "@/features/admin/hooks/useAudit";
import { actionConfig, buildDescription, fallbackConfig } from "@/features/admin/lib/auditFormat";
import { safeDistanceToNow, useDateLocale } from "@/i18n/dateLocale";

const RECENT = 10;

/** The latest staff actions (approvals, deletions, role changes…), newest first. */
export function StaffActivity() {
    const { t } = useTranslation();
    const dateLocale = useDateLocale();
    const { data, isLoading, isError } = useAuditLogs({ limit: RECENT });

    return (
        <section aria-labelledby="mod-activity" className="mb-6">
            <div className="flex items-center justify-between mb-3">
                <h2 id="mod-activity" className="text-[13px] font-semibold text-foreground">
                    {t("modHome.activity.title")}
                </h2>
                <Link
                    to="/admin/audit"
                    className="text-[12px] text-muted-foreground hover:text-foreground inline-flex items-center gap-1"
                >
                    {t("modHome.activity.viewAll")}
                    <ArrowRight className="h-3 w-3 rtl:rotate-180" />
                </Link>
            </div>
            <div className="liquid-glass-subtle rounded-xl px-2 py-2">
                {isLoading ? (
                    <div className="space-y-2 p-2">
                        {Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-8 w-full" />)}
                    </div>
                ) : isError ? (
                    <p className="text-[13px] text-muted-foreground px-3 py-4">{t("modHome.activity.loadFailed")}</p>
                ) : !data?.length ? (
                    <p className="text-[13px] text-muted-foreground px-3 py-4">{t("modHome.activity.empty")}</p>
                ) : (
                    <ul>
                        {data.map((log) => {
                            const config = actionConfig[log.action] ?? fallbackConfig;
                            const Icon = config.icon;
                            return (
                                <li key={log.id} className="flex items-center gap-3 px-3 py-2">
                                    <span className={`h-7 w-7 rounded-full flex items-center justify-center shrink-0 ${config.bgColor}`}>
                                        <Icon className={`h-3.5 w-3.5 ${config.color}`} />
                                    </span>
                                    <span className="text-[13px] text-foreground flex-1 min-w-0 truncate">
                                        {buildDescription(t, log)}
                                    </span>
                                    <span className="text-xs text-muted-foreground shrink-0">
                                        {safeDistanceToNow(log.timestamp, dateLocale)}
                                    </span>
                                </li>
                            );
                        })}
                    </ul>
                )}
            </div>
        </section>
    );
}
