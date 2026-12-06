import { useMemo, useState, useEffect } from "react";
import { GraduationCap, Plus, Pencil, Trash2, Search, Users } from "lucide-react";
import { toast } from "sonner";
import { Trans, useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
    Dialog, DialogContent, DialogDescription, DialogFooter,
    DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { useCourses } from "@/features/courses/hooks/useCatalog";
import { Avatar } from "@/features/directory/components/Avatar";
import { TranslatedNameFields, TranslationsLine } from "@/features/directory/components/TranslatedNameFields";
import { EMPTY_TRANSLATIONS, translationsOf, translationsPayload } from "@/features/directory/components/translations";
import { Label } from "@/components/ui/label";
import { AssignmentManager } from "@/features/directory/components/AssignmentManager";
import {
    useDirectoryLecturers, useCreateLecturer, useUpdateLecturer, useDeleteLecturer,
    useLecturerCourses, useAssignLecturerCourse, useUnassignLecturerCourse,
} from "@/features/directory/hooks/useDirectory";
import type { LecturerWithCount } from "@/features/directory/api/directoryService";
import type { Course } from "@/types/domain";

const SKELETON_COUNT = 7;

export default function LecturersPage() {
    const { t } = useTranslation();
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [search, setSearch] = useState("");
    
    // Dialog states
    const [creating, setCreating] = useState(false);
    const [renaming, setRenaming] = useState<LecturerWithCount | null>(null);
    const [deleting, setDeleting] = useState<LecturerWithCount | null>(null);

    const { data: lecturers = [], isLoading, isError, error } = useDirectoryLecturers();

    // Catch any error silently without crashing, or use toast.
    useEffect(() => {
        if (isError && error) {
            toast.error(t("directory.lecturers.fetchFailed", { message: (error as Error).message }));
        }
    }, [isError, error, t]);

    const selected = lecturers.find((l) => l.id === selectedId) ?? null;

    const filtered = useMemo(
        () => lecturers.filter((l) => [l.name, l.nameHe, l.nameAr].some((n) => n?.toLowerCase().includes(search.trim().toLowerCase()))),
        [lecturers, search],
    );

    return (
        <div className="animate-fade-in pb-20">
            {/* Header */}
            <div className="py-4 mb-6 flex flex-wrap items-end justify-between gap-3">
                <div>
                    <div className="flex items-center gap-3 mb-1">
                        <GraduationCap className="h-5 w-5 text-blue-400" />
                        <h1 className="text-[28px] font-display font-bold text-foreground tracking-[-0.03em]">
                            {t("directory.lecturers.title")}
                        </h1>
                        {!isLoading && (
                            <span className="text-[12px] font-medium text-muted-foreground/70 bg-foreground/5 rounded-full px-2.5 py-0.5">
                                {lecturers.length}
                            </span>
                        )}
                    </div>
                    <p className="text-[13px] text-muted-foreground ms-8">
                        {t("directory.lecturers.subtitle")}
                    </p>
                </div>
                <Button onClick={() => setCreating(true)} className="gap-2">
                    <Plus className="h-4 w-4" /> {t("directory.lecturers.new")}
                </Button>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-[340px_1fr] gap-4 items-start">
                {/* Left: searchable lecturer list */}
                <div className="liquid-glass-subtle rounded-2xl p-2.5 flex flex-col">
                    <div className="relative mb-2.5">
                        <Search className="absolute start-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground/40 pointer-events-none" />
                        <Input
                            placeholder={t("directory.lecturers.search")}
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            className="ps-9 h-10 bg-background/40"
                        />
                    </div>

                    <div className="space-y-1 overflow-auto pr-0.5 max-h-[calc(100vh-280px)] min-h-[200px]">
                        {isLoading ? (
                            Array.from({ length: SKELETON_COUNT }).map((_, i) => (
                                <div key={i} className="flex items-center gap-3 px-2.5 py-2.5">
                                    <Skeleton className="h-10 w-10 rounded-lg" />
                                    <div className="flex-1 space-y-1.5">
                                        <Skeleton className="h-3.5 w-2/3" />
                                        <Skeleton className="h-2.5 w-1/3" />
                                    </div>
                                </div>
                            ))
                        ) : lecturers.length === 0 ? (
                            <div className="flex flex-col items-center justify-center text-center py-12 px-4">
                                <GraduationCap className="h-9 w-9 text-muted-foreground/30 mb-3" />
                                <p className="text-[13px] text-muted-foreground mb-3">{t("directory.lecturers.empty")}</p>
                                <Button size="sm" onClick={() => setCreating(true)} className="gap-1.5">
                                    <Plus className="h-3.5 w-3.5" /> {t("directory.addFirst")}
                                </Button>
                            </div>
                        ) : filtered.length === 0 ? (
                            <p className="text-center text-muted-foreground/60 py-10 text-[13px]">
                                {t("directory.lecturers.noMatch", { search })}
                            </p>
                        ) : (
                            filtered.map((lec) => {
                                const active = selectedId === lec.id;
                                return (
                                    <div
                                        key={lec.id}
                                        onClick={() => setSelectedId(lec.id)}
                                        role="button"
                                        tabIndex={0}
                                        onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setSelectedId(lec.id); } }}
                                        className={`group flex items-center gap-3 px-2.5 py-2 rounded-xl cursor-pointer transition-all outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 ${
                                            active
                                                ? "bg-blue-500/[0.10] border border-blue-500/25"
                                                : "border border-transparent hover:bg-foreground/5"
                                        }`}
                                    >
                                        <Avatar name={lec.name} />
                                        <div className="flex-1 min-w-0">
                                            <p className={`truncate text-[14px] ${active ? "text-foreground font-semibold" : "text-foreground/90"}`}>
                                                {lec.name}
                                            </p>
                                            <TranslationsLine nameHe={lec.nameHe} nameAr={lec.nameAr} />
                                            <p className="text-[11px] text-muted-foreground/60">
                                                {t("directory.courseCount", { count: lec.courseCount })}
                                            </p>
                                        </div>
                                        <div className={`flex items-center gap-0.5 transition-opacity ${active ? "opacity-100" : "opacity-0 group-hover:opacity-100 focus-within:opacity-100"}`}>
                                            <button
                                                onClick={(e) => { e.stopPropagation(); setRenaming(lec); }}
                                                className="p-1.5 rounded-lg text-muted-foreground/60 hover:text-foreground hover:bg-foreground/10 transition-colors"
                                                aria-label={t("directory.renameX", { name: lec.name })}
                                            >
                                                <Pencil className="h-3.5 w-3.5" />
                                            </button>
                                            <button
                                                onClick={(e) => { e.stopPropagation(); setDeleting(lec); }}
                                                className="p-1.5 rounded-lg text-muted-foreground/60 hover:text-red-400 hover:bg-red-500/10 transition-colors"
                                                aria-label={t("directory.deleteX", { name: lec.name })}
                                            >
                                                <Trash2 className="h-3.5 w-3.5" />
                                            </button>
                                        </div>
                                    </div>
                                );
                            })
                        )}
                    </div>
                </div>

                {/* Right: assigned courses */}
                <div className="liquid-glass-subtle rounded-2xl p-5 lg:p-6 min-h-[420px]">
                    {selected ? (
                        <LecturerCoursePanel
                            lecturer={selected}
                            onRename={() => setRenaming(selected)}
                            onDelete={() => setDeleting(selected)}
                        />
                    ) : (
                        <div className="flex flex-col items-center justify-center h-full text-center py-20">
                            <div className="h-14 w-14 rounded-2xl bg-foreground/5 flex items-center justify-center mb-4">
                                <Users className="h-7 w-7 text-muted-foreground/40" />
                            </div>
                            <p className="text-[15px] font-medium text-foreground/80 mb-1">{t("directory.lecturers.noneSelected")}</p>
                            <p className="text-[13px] text-muted-foreground max-w-xs">
                                {t("directory.lecturers.noneSelectedBody")}
                            </p>
                        </div>
                    )}
                </div>
            </div>

            <CreateLecturerDialog 
                open={creating} 
                onOpenChange={setCreating} 
                onSuccess={(id) => setSelectedId(id)} 
            />

            <RenameLecturerDialog 
                lecturer={renaming} 
                onClose={() => setRenaming(null)} 
            />

            <DeleteLecturerDialog 
                lecturer={deleting} 
                onClose={() => setDeleting(null)} 
                onDeleted={(id) => {
                    if (selectedId === id) setSelectedId(null);
                }} 
            />
        </div>
    );
}

// ---------------------------------------------------------------------------
// Dialog Components
// ---------------------------------------------------------------------------

function CreateLecturerDialog({
    open,
    onOpenChange,
    onSuccess,
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onSuccess: (id: string) => void;
}) {
    const { t } = useTranslation();
    const [newName, setNewName] = useState("");
    const [translations, setTranslations] = useState(EMPTY_TRANSLATIONS);
    const createLecturer = useCreateLecturer();

    useEffect(() => {
        if (open) { setNewName(""); setTranslations(EMPTY_TRANSLATIONS); }
    }, [open]);

    const handleCreate = () => {
        const name = newName.trim();
        if (!name) { toast.error(t("directory.nameRequired")); return; }
        createLecturer.mutate({ name, ...translationsPayload(translations) }, {
            onSuccess: (created) => {
                onOpenChange(false);
                if (created?.id) onSuccess(created.id);
            },
        });
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>{t("directory.lecturers.newTitle")}</DialogTitle>
                    <DialogDescription>{t("directory.lecturers.newBody")}</DialogDescription>
                </DialogHeader>
                <div className="space-y-1.5">
                    <Label htmlFor="english-name">{t("directory.translations.en")}</Label>
                    <Input
                        id="english-name"
                        autoFocus
                        placeholder={t("directory.lecturers.namePlaceholder")}
                        value={newName}
                        onChange={(e) => setNewName(e.target.value)}
                        onKeyDown={(e) => e.key === "Enter" && handleCreate()}
                    />
                </div>
                <TranslatedNameFields value={translations} onChange={setTranslations} onEnter={handleCreate} />
                <DialogFooter>
                    <Button variant="outline" onClick={() => onOpenChange(false)}>{t("common.cancel")}</Button>
                    <Button onClick={handleCreate} disabled={createLecturer.isPending}>{t("directory.create")}</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

function RenameLecturerDialog({
    lecturer,
    onClose,
}: {
    lecturer: LecturerWithCount | null;
    onClose: () => void;
}) {
    const { t } = useTranslation();
    const [renameValue, setRenameValue] = useState("");
    const [translations, setTranslations] = useState(EMPTY_TRANSLATIONS);
    const updateLecturer = useUpdateLecturer();

    useEffect(() => {
        if (lecturer) { setRenameValue(lecturer.name); setTranslations(translationsOf(lecturer)); }
    }, [lecturer]);

    const handleRename = () => {
        if (!lecturer) return;
        const name = renameValue.trim();
        if (!name) { toast.error(t("directory.nameRequired")); return; }
        updateLecturer.mutate({ id: lecturer.id, name, ...translationsPayload(translations) }, { onSuccess: onClose });
    };

    return (
        <Dialog open={!!lecturer} onOpenChange={(o) => !o && onClose()}>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>{t("directory.lecturers.renameTitle")}</DialogTitle>
                    <DialogDescription className="sr-only">{t("directory.lecturers.renameTitle")}</DialogDescription>
                </DialogHeader>
                <div className="space-y-1.5">
                    <Label htmlFor="english-name">{t("directory.translations.en")}</Label>
                    <Input
                        id="english-name"
                        autoFocus
                        value={renameValue}
                        onChange={(e) => setRenameValue(e.target.value)}
                        onKeyDown={(e) => e.key === "Enter" && handleRename()}
                    />
                </div>
                <TranslatedNameFields value={translations} onChange={setTranslations} onEnter={handleRename} />
                <DialogFooter>
                    <Button variant="outline" onClick={onClose}>{t("common.cancel")}</Button>
                    <Button onClick={handleRename} disabled={updateLecturer.isPending}>{t("directory.save")}</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

function DeleteLecturerDialog({
    lecturer,
    onClose,
    onDeleted,
}: {
    lecturer: LecturerWithCount | null;
    onClose: () => void;
    onDeleted: (id: string) => void;
}) {
    const { t } = useTranslation();
    const deleteLecturer = useDeleteLecturer();

    return (
        <Dialog open={!!lecturer} onOpenChange={(o) => !o && onClose()}>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>{t("directory.lecturers.deleteTitle")}</DialogTitle>
                    <DialogDescription>
                        <Trans i18nKey="directory.lecturers.deleteBody" values={{ name: lecturer?.name ?? "" }} components={{ strong: <strong /> }} />
                    </DialogDescription>
                </DialogHeader>
                <DialogFooter>
                    <Button variant="outline" onClick={onClose}>{t("common.cancel")}</Button>
                    <Button
                        variant="destructive"
                        disabled={deleteLecturer.isPending}
                        onClick={() => {
                            if (!lecturer) return;
                            deleteLecturer.mutate(lecturer.id, {
                                onSuccess: () => {
                                    onDeleted(lecturer.id);
                                    onClose();
                                },
                            });
                        }}
                    >
                        {t("common.delete")}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

// ---------------------------------------------------------------------------
// Right panel: a lecturer's assigned courses
// ---------------------------------------------------------------------------

function LecturerCoursePanel({
    lecturer, onRename, onDelete,
}: {
    lecturer: LecturerWithCount;
    onRename: () => void;
    onDelete: () => void;
}) {
    const { t } = useTranslation();
    const { data: assigned = [], isLoading } = useLecturerCourses(lecturer.id);
    const { data: allCourses = [] } = useCourses({});
    const assign = useAssignLecturerCourse();
    const unassign = useUnassignLecturerCourse();

    return (
        <div className="space-y-6">
            {/* Panel header */}
            <div className="flex items-start gap-3">
                <Avatar name={lecturer.name} />
                <div className="flex-1 min-w-0">
                    <h2 className="text-[17px] font-semibold text-foreground truncate">{lecturer.name}</h2>
                    <p className="text-[12px] text-muted-foreground">
                        {isLoading ? t("directory.lecturers.loadingCourses") : t("directory.lecturers.teaching", { count: assigned.length })}
                    </p>
                </div>
                <div className="flex items-center gap-1.5">
                    <Button variant="outline" size="sm" className="h-8 gap-1.5" onClick={onRename}>
                        <Pencil className="h-3.5 w-3.5" /> {t("directory.rename")}
                    </Button>
                    <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 text-muted-foreground hover:text-red-400 hover:bg-red-500/10"
                        onClick={onDelete}
                        aria-label={t("directory.lecturers.deleteTitle")}
                    >
                        <Trash2 className="h-4 w-4" />
                    </Button>
                </div>
            </div>

            <div className="h-px bg-border" />

            <AssignmentManager<Course, Course>
                assignedHeading={t("directory.lecturers.assigned")}
                addHeading={t("directory.lecturers.assign")}
                searchPlaceholder={t("directory.lecturers.searchCourses")}
                assigned={assigned}
                pool={allCourses}
                isLoading={isLoading}
                assigning={assign.isPending}
                assignedId={(c) => c.id}
                poolId={(c) => c.id}
                renderAssigned={(c) => (
                    <span>
                        <span className="font-medium">{c.code}</span>
                        <span className="text-blue-300/70"> {c.name}</span>
                    </span>
                )}
                renderPoolItem={(c) => (
                    <span>
                        <span className="font-medium text-foreground/80">{c.code}</span> {c.name}
                    </span>
                )}
                poolSearchText={(c) => `${c.code} ${c.name}`}
                onAdd={(courseId) => assign.mutate({ lecturerId: lecturer.id, courseId })}
                onRemove={(courseId) => unassign.mutate({ lecturerId: lecturer.id, courseId })}
                emptyAssigned={t("directory.lecturers.emptyAssigned")}
                emptyPool={t("directory.lecturers.emptyPool")}
            />
        </div>
    );
}
