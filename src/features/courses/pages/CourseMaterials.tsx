import { useState } from "react";
import { useParams, Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { materialTypeLabel } from "@/i18n/labels";
import { FileText, AlertCircle, FolderOpen, RefreshCw, FilePlus } from "lucide-react";
import { useFiles } from "@/features/files/hooks/useFiles";
import { useLecturers, useTypes } from "@/features/courses/hooks/useCatalog";
import { useRequestMaterials } from "@/features/files/hooks/useMaterialRequests";
import { RequestFilesDialog } from "@/features/courses/components/RequestFilesDialog";
import type { File as CourseFile } from "@/types/domain";
import { useLocalizedName } from "@/i18n/catalogName";

const typeBadgeColors: Record<string, string> = {
    Slides: "bg-blue-500/15 text-blue-400 border-blue-500/20",
    Notes: "bg-emerald-500/15 text-emerald-400 border-emerald-500/20",
    Homeworks: "bg-amber-500/15 text-amber-400 border-amber-500/20",
    "Past Papers": "bg-blue-500/15 text-blue-400 border-blue-500/20",
};

function FileCard({ file, courseId, typeName, lecturerName }: { file: CourseFile; courseId: string; typeName?: string; lecturerName?: string }) {
    const { t } = useTranslation();
    const typeLabel = materialTypeLabel(typeName);
    return (
        <Link
            to={`/courses/${courseId}/files/${file.id}`}
            className="glass-card p-4 flex items-center gap-4 group hover:bg-foreground/5 transition-all"
        >
            <div className="w-10 h-10 rounded-xl bg-foreground/5 flex items-center justify-center shrink-0 group-hover:bg-blue-500/15 transition-colors">
                <FileText className="h-4.5 w-4.5 text-muted-foreground group-hover:text-blue-400 transition-colors" />
            </div>
            <div className="flex-1 min-w-0">
                <p className="text-[14px] font-medium text-foreground truncate group-hover:text-blue-300 transition-colors">
                    <span dir="auto">{file.title}</span>
                </p>
                <p className="text-[12px] text-muted-foreground/70 mt-0.5">
                    {typeLabel} · <span dir="auto">{lecturerName ?? t("course.list.unknownLecturer")}</span> · {file.materialYear}
                </p>
            </div>
            <span
                className={`text-[11px] font-medium px-2.5 py-1 rounded-lg border shrink-0 ${(typeName && typeBadgeColors[typeName]) ?? "bg-foreground/5 text-muted-foreground border-border"}`}
            >
                {typeLabel}
            </span>
        </Link>
    );
}

function FileListSkeleton() {
    return (
        <div className="space-y-3">
            {[1, 2, 3, 4].map((i) => (
                <div key={i} className="glass-card p-4 flex items-center gap-4 animate-pulse">
                    <div className="w-10 h-10 rounded-xl bg-foreground/5" />
                    <div className="flex-1 space-y-2">
                        <div className="h-4 rounded bg-foreground/5 w-3/4" />
                        <div className="h-3 rounded bg-foreground/5 w-1/2" />
                    </div>
                    <div className="h-6 w-16 rounded-lg bg-foreground/5" />
                </div>
            ))}
        </div>
    );
}

export default function CourseMaterials() {
    const { t } = useTranslation();
    const { name: localName } = useLocalizedName();
    const { courseId } = useParams<{ courseId: string }>();
    const { data: files, isLoading, error, refetch } = useFiles({ courseId: courseId! });
    const { data: lecturers = [] } = useLecturers({ courseId: courseId! });
    const { data: types = [] } = useTypes();
    const lecturerNameById = new Map(lecturers.map((lecturer) => [lecturer.id, localName(lecturer)]));
    const typeNameById = new Map(types.map((type) => [type.id, type.displayName]));

    const [requestOpen, setRequestOpen] = useState(false);
    const requestMaterials = useRequestMaterials();

    if (isLoading) {
        return <FileListSkeleton />;
    }

    if (error) {
        return (
            <div className="flex flex-col items-center justify-center py-16 text-center space-y-4">
                <div className="w-14 h-14 rounded-2xl bg-red-500/10 flex items-center justify-center">
                    <AlertCircle className="h-6 w-6 text-red-400" />
                </div>
                <div className="space-y-1">
                    <p className="text-[15px] font-medium text-foreground">{t("course.list.materials.error")}</p>
                    <p className="text-[13px] text-muted-foreground">{t("course.list.errorBody")}</p>
                </div>
                <button
                    onClick={() => refetch()}
                    className="flex items-center gap-2 px-4 py-2 rounded-xl text-[13px] text-blue-400 hover:bg-blue-500/10 transition-all"
                >
                    <RefreshCw className="h-3.5 w-3.5" />
                    {t("common.retry")}
                </button>
            </div>
        );
    }

    if (!files || files.length === 0) {
        return (
            <>
                <div className="flex flex-col items-center justify-center py-16 text-center space-y-3">
                    <div className="w-14 h-14 rounded-2xl bg-foreground/5 flex items-center justify-center">
                        <FolderOpen className="h-6 w-6 text-muted-foreground/30" />
                    </div>
                    <div className="space-y-1">
                        <p className="text-[15px] font-medium text-foreground">{t("course.list.materials.empty")}</p>
                        <p className="text-[13px] text-muted-foreground">{t("course.list.emptyBody")}</p>
                    </div>
                    <button
                        onClick={() => setRequestOpen(true)}
                        className="flex items-center gap-2 px-4 py-2 rounded-xl text-[13px] text-blue-400 hover:bg-blue-500/10 transition-all"
                    >
                        <FilePlus className="h-3.5 w-3.5" />
                        {t("course.list.materials.request")}
                    </button>
                </div>
                <RequestFilesDialog
                    open={requestOpen}
                    onOpenChange={setRequestOpen}
                    pending={requestMaterials.isPending}
                    typeLabel={t("course.list.materials.label")}
                    onConfirm={() =>
                        requestMaterials.mutate(
                            { courseId: courseId! },
                            { onSuccess: () => setRequestOpen(false) },
                        )
                    }
                />
            </>
        );
    }

    return (
        <div className="space-y-3 animate-fade-in">
            {files.map((file) => (
                <FileCard
                    key={file.id}
                    file={file}
                    courseId={courseId!}
                    typeName={typeNameById.get(file.typeId)}
                    lecturerName={lecturerNameById.get(file.lecturerId)}
                />
            ))}
        </div>
    );
}
