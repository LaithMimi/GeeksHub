import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ClipboardList, Flag, DatabaseZap, type LucideIcon } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { useRequestStats } from "@/features/files/hooks/useRequests";
import { useOpenReportCount } from "@/features/admin/hooks/useReports";
import { useFailedEmbeddingCount } from "@/features/admin/hooks/useEmbeddings";
import { safeDistanceToNow, useDateLocale } from "@/i18n/dateLocale";

interface TileProps {
    label: string;
    value: number | undefined;
    hint: string;
    icon: LucideIcon;
    loading: boolean;
    error: boolean;
    /** Where to go to deal with it; omitted when there's no page for it. */
    href?: string;
}

/** A count that wants action: highlighted when non-zero, quiet when clear. */
const Tile = ({ label, value, hint, icon: Icon, loading, error, href }: TileProps) => {
    const { t } = useTranslation();
    const pending = !loading && !error && (value ?? 0) > 0;
    const body = (
        <div
            className={`liquid-glass-subtle rounded-xl px-5 py-4 h-full flex items-start justify-between gap-3 transition-colors ${
                pending ? "border border-amber-500/30" : ""
            } ${href ? "hover:bg-foreground/5" : ""}`}
        >
            <div className="min-w-0">
                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1">{label}</p>
                {loading ? (
                    <Skeleton className="h-8 w-12" />
                ) : (
                    <div className={`text-2xl font-bold ${pending ? "text-amber-700 dark:text-amber-300" : "text-foreground"}`}>
                        {error ? "—" : value ?? 0}
                    </div>
                )}
                <p className="text-[12px] text-muted-foreground mt-0.5">
                    {error ? t("modHome.attention.loadFailed") : hint}
                </p>
            </div>
            <Icon className={`h-6 w-6 shrink-0 ${pending ? "text-amber-400" : "text-muted-foreground/50"}`} />
        </div>
    );
    return href ? <Link to={href} className="block rounded-xl">{body}</Link> : body;
};

export function NeedsAttention() {
    const { t } = useTranslation();
    const dateLocale = useDateLocale();
    const requests = useRequestStats();
    const reports = useOpenReportCount();
    const embeddings = useFailedEmbeddingCount();

    const pending = requests.data?.pending ?? 0;
    const oldest = requests.data?.oldestPendingAt;

    return (
        <section aria-labelledby="mod-attention" className="mb-6">
            <h2 id="mod-attention" className="text-[13px] font-semibold text-foreground mb-3">
                {t("modHome.attention.title")}
            </h2>
            <div className="grid gap-4 sm:grid-cols-3">
                <Tile
                    label={t("modHome.attention.pending")}
                    value={requests.data?.pending}
                    hint={pending > 0 && oldest
                        ? t("modHome.attention.oldest", { age: safeDistanceToNow(oldest, dateLocale) })
                        : t("modHome.attention.queueClear")}
                    icon={ClipboardList}
                    loading={requests.isLoading}
                    error={requests.isError}
                    href="/admin/requests"
                />
                <Tile
                    label={t("modHome.attention.reports")}
                    value={reports.data}
                    hint={t("modHome.attention.reportsHint")}
                    icon={Flag}
                    loading={reports.isLoading}
                    error={reports.isError}
                    href="/admin/reports"
                />
                <Tile
                    label={t("modHome.attention.embeddings")}
                    value={embeddings.data}
                    hint={t("modHome.attention.embeddingsHint")}
                    icon={DatabaseZap}
                    loading={embeddings.isLoading}
                    error={embeddings.isError}
                />
            </div>
        </section>
    );
}
