import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useDateLocale, safeDistanceToNow } from "@/i18n/dateLocale";
import { BookOpen, Clock, FileText, Trash2, Loader2, History } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useRecentFiles, useClearRecentFiles } from "@/features/files/hooks/useFiles";
import { useCourses } from "@/features/courses/hooks/useCatalog";
import { useLocalizedName } from "@/i18n/catalogName";

export default function Recent() {
    const { t } = useTranslation();
    const { name: localName } = useLocalizedName();
    const locale = useDateLocale();
    const { data: recentFiles, isLoading } = useRecentFiles();
    const { mutate: clearHistory } = useClearRecentFiles();
    const { data: courses } = useCourses({});

    if (isLoading) {
        return (
            <div className="flex items-center justify-center min-h-[50vh]">
                <Loader2 className="h-8 w-8 animate-spin text-blue-400" />
            </div>
        );
    }

    if (!recentFiles || recentFiles.length === 0) {
        return (
            <div className="flex flex-col items-center justify-center min-h-[60vh] text-center space-y-4 animate-fade-in">
                <div className="w-16 h-16 rounded-2xl liquid-glass flex items-center justify-center">
                    <History className="h-7 w-7 text-muted-foreground/50" />
                </div>
                <div className="space-y-2">
                    <h2 className="text-2xl font-display font-bold text-foreground">{t("recent.empty.title")}</h2>
                    <p className="text-muted-foreground max-w-sm mx-auto text-[14px]">
                        {t("recent.empty.body")}
                    </p>
                </div>
                <Button asChild className="gradient-bg border-0 glow-blue-soft">
                    <Link to="/courses">{t("dashboard.noCourses.cta")}</Link>
                </Button>
            </div>
        );
    }

    return (
        <div className="space-y-6 animate-fade-in">
            <div className="flex items-center justify-between">
                <div>
                    <h1 className="text-[32px] font-display font-bold text-foreground tracking-[-0.03em]">{t("dashboard.recentFiles")}</h1>
                    <p className="text-muted-foreground mt-1 text-[14px]">{t("recent.subtitle")}</p>
                </div>
                <button
                    onClick={() => clearHistory()}
                    className="flex items-center gap-2 px-4 py-2 rounded-xl text-[13px] text-muted-foreground hover:text-red-400 hover:bg-red-500/10 transition-all"
                >
                    <Trash2 className="h-3.5 w-3.5" />
                    {t("recent.clear")}
                </button>
            </div>

            <div className="liquid-glass rounded-2xl overflow-hidden">
                <div className="px-6 py-4 border-b border-border">
                    <h3 className="text-[15px] font-display font-semibold text-foreground/70">{t("recent.history")}</h3>
                </div>
                <div className="divide-y divide-border">
                    {recentFiles.map((file) => (
                        <Link
                            key={file.id}
                            to={`/courses/${file.courseId}/files/${file.id}`}
                            className="flex items-center gap-4 px-6 py-4 hover:bg-foreground/5 transition-colors group"
                        >
                            <div className="w-10 h-10 rounded-xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center shrink-0 group-hover:bg-blue-500/20 transition-colors">
                                <FileText className="h-4.5 w-4.5 text-blue-400" />
                            </div>
                            <div className="flex-1 min-w-0">
                                <div className="flex items-center gap-2 mb-0.5">
                                    <p dir="auto" className="font-medium text-foreground truncate text-[14px] group-hover:text-blue-300 transition-colors">
                                        {file.title}
                                    </p>
                                </div>
                                <p className="text-[12px] text-muted-foreground/70 flex items-center gap-2">
                                    <BookOpen className="h-3 w-3" />
                                    <span dir="auto" className="truncate">{localName(courses?.find(c => c.id === file.courseId)) ?? file.courseId}</span>
                                </p>
                            </div>
                            <div className="text-[12px] text-muted-foreground/50 flex items-center gap-1.5 whitespace-nowrap">
                                <Clock className="h-3 w-3" />
                                {safeDistanceToNow(file.viewedAt, locale)}
                            </div>
                        </Link>
                    ))}
                </div>
            </div>
        </div>
    );
}
