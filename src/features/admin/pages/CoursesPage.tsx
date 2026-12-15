import { useState, useRef, useEffect, useMemo } from "react";
import {
    BookOpen, Plus, Pencil, Trash2, ChevronRight, ChevronDown, Loader2, Search, AlertTriangle,
} from "lucide-react";
import { toast } from "sonner";
import { Trans, useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
    Dialog, DialogContent, DialogDescription, DialogFooter,
    DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
    Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { ACADEMIC_YEARS, SEMESTER_LABELS } from "@/lib/catalog";
import { useCourses, useMajors } from "@/features/courses/hooks/useCatalog";
import { AssignmentManager } from "@/features/directory/components/AssignmentManager";
import { TranslatedNameFields, TranslationsLine } from "@/features/directory/components/TranslatedNameFields";
import { translationsOf, translationsPayload } from "@/features/directory/components/translations";
import { useLocalizedName } from "@/i18n/catalogName";
import {
    useCreateCourse, useUpdateCourse, useDeleteCourse, useCourseLecturers,
    useDirectoryLecturers, useAssignLecturerCourse, useUnassignLecturerCourse, useUnstaffedCourses,
} from "@/features/directory/hooks/useDirectory";
import type { CourseInput, LecturerWithCount } from "@/features/directory/api/directoryService";
import type { Course, Lecturer } from "@/types/domain";

export default function CoursesPage() {
    const { t } = useTranslation();
    const [search, setSearch] = useState("");
    const [expandedId, setExpandedId] = useState<string | null>(null);
    const [showForm, setShowForm] = useState(false);
    const [editing, setEditing] = useState<Course | null>(null);
    const [deleting, setDeleting] = useState<Course | null>(null);
    const [onlyUnstaffed, setOnlyUnstaffed] = useState(false);

    const { data: courses = [], isLoading } = useCourses({});
    const { data: majors = [] } = useMajors();
    const deleteCourse = useDeleteCourse();
    const { data: unstaffed = [] } = useUnstaffedCourses();
    const unstaffedIds = useMemo(() => new Set(unstaffed.map((c) => c.id)), [unstaffed]);

    const { name: localName } = useLocalizedName();
    const majorName = (id: string) => localName(majors.find((m) => m.id === id)) ?? "—";

    const q = search.toLowerCase();
    const filtered = courses.filter((c) =>
        (!onlyUnstaffed || unstaffedIds.has(c.id)) &&
        [c.name, c.nameHe, c.nameAr, c.code].some((n) => n?.toLowerCase().includes(q))
    );

    const openCreate = () => { setEditing(null); setShowForm(true); };
    const openEdit = (course: Course) => { setEditing(course); setShowForm(true); };

    return (
        <div className="animate-fade-in pb-20">
            <div className="py-4 mb-6">
                <div className="flex items-center gap-3 mb-1">
                    <BookOpen className="h-5 w-5 text-blue-400" />
                    <h1 className="text-[28px] font-display font-bold text-foreground tracking-[-0.03em]">
                        {t("directory.courses.title")}
                    </h1>
                </div>
                <p className="text-[13px] text-muted-foreground ms-8">
                    {t("directory.courses.subtitle")}
                </p>
            </div>

            {/* Needs attention: courses nobody can upload to yet */}
            {unstaffed.length > 0 && (
                <div
                    role="alert"
                    className="mb-5 flex items-start gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3"
                >
                    <AlertTriangle className="h-5 w-5 text-amber-400 shrink-0 mt-0.5" />
                    <div className="flex-1 text-[13px]">
                        <p className="font-semibold text-foreground">
                            {t("directory.courses.unstaffedTitle", { count: unstaffed.length })}
                        </p>
                        <p className="text-muted-foreground">
                            {t("directory.courses.unstaffedBody")}
                        </p>
                    </div>
                    <Button
                        size="sm"
                        variant={onlyUnstaffed ? "default" : "outline"}
                        onClick={() => setOnlyUnstaffed((v) => !v)}
                        aria-pressed={onlyUnstaffed}
                    >
                        {onlyUnstaffed ? t("directory.courses.showAll") : t("directory.courses.showThese")}
                    </Button>
                </div>
            )}

            {/* Toolbar */}
            <div className="flex gap-3 mb-5">
                <div className="relative flex-1">
                    <Search className="absolute start-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground/70 pointer-events-none" />
                    <Input
                        placeholder={t("directory.courses.search")}
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        className="ps-9"
                    />
                </div>
                <Button onClick={openCreate} className="gap-2">
                    <Plus className="h-4 w-4" /> {t("directory.courses.new")}
                </Button>
            </div>

            {isLoading ? (
                <div className="flex justify-center py-16">
                    <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
                </div>
            ) : filtered.length === 0 ? (
                <p className="text-center text-muted-foreground py-12 text-[14px]">{t("directory.courses.empty")}</p>
            ) : (
                <div className="space-y-2">
                    {filtered.map((course) => (
                        <div key={course.id} className="liquid-glass-subtle rounded-xl overflow-hidden">
                            <div className="flex items-center gap-3 px-4 py-3.5">
                                <button
                                    onClick={() => setExpandedId(expandedId === course.id ? null : course.id)}
                                    className="text-muted-foreground hover:text-foreground transition-colors shrink-0"
                                    aria-label={t("directory.courses.toggleLecturers")}
                                    aria-expanded={expandedId === course.id}
                                >
                                    {expandedId === course.id
                                        ? <ChevronDown className="h-4 w-4" />
                                        : <ChevronRight className="h-4 w-4" />}
                                </button>
                                <div className="flex-1 min-w-0">
                                    <span className="text-[14px] font-semibold text-foreground">{course.name}</span>
                                    <span className="ms-2 text-[12px] text-muted-foreground">{course.code}</span>
                                    {unstaffedIds.has(course.id) && (
                                        <span className="ms-2 inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-xs font-medium text-amber-400">
                                            <AlertTriangle className="h-3 w-3" /> {t("directory.courses.noLecturer")}
                                        </span>
                                    )}
                                    <TranslationsLine nameHe={course.nameHe} nameAr={course.nameAr} />
                                </div>
                                <span className="text-xs text-muted-foreground shrink-0 hidden sm:inline">
                                    {majorName(course.majorId)} · {t("catalog.yearN", { n: course.yearId })} · {t(`catalog.semesters.${course.semester ?? 0}`, { defaultValue: "—" })}
                                </span>
                                <button
                                    onClick={() => openEdit(course)}
                                    className="text-muted-foreground hover:text-foreground transition-colors"
                                    aria-label={t("directory.editX", { name: course.name })}
                                >
                                    <Pencil className="h-4 w-4" />
                                </button>
                                <button
                                    onClick={() => setDeleting(course)}
                                    className="text-muted-foreground hover:text-red-400 transition-colors"
                                    aria-label={t("directory.deleteX", { name: course.name })}
                                >
                                    <Trash2 className="h-4 w-4" />
                                </button>
                            </div>
                            {expandedId === course.id && (
                                <div className="border-t border-border px-4 py-4">
                                    <CourseLecturers courseId={course.id} />
                                </div>
                            )}
                        </div>
                    ))}
                </div>
            )}

            {showForm && (
                <CourseFormDialog
                    key={editing?.id ?? "new"}
                    course={editing}
                    majors={majors}
                    onClose={() => setShowForm(false)}
                />
            )}

            {/* Delete dialog */}
            <Dialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>{t("directory.courses.deleteTitle")}</DialogTitle>
                        <DialogDescription>
                            <Trans i18nKey="directory.courses.deleteBody" values={{ name: `${deleting?.code ?? ""} · ${deleting?.name ?? ""}` }} components={{ strong: <strong /> }} />
                        </DialogDescription>
                    </DialogHeader>
                    <DialogFooter>
                        <Button variant="outline" onClick={() => setDeleting(null)}>{t("common.cancel")}</Button>
                        <Button
                            variant="destructive"
                            disabled={deleteCourse.isPending}
                            onClick={() => {
                                if (!deleting) return;
                                deleteCourse.mutate(deleting.id, { onSuccess: () => setDeleting(null) });
                            }}
                        >
                            {t("common.delete")}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    );
}

// ---------------------------------------------------------------------------
// Assigned lecturers (expandable row)
// ---------------------------------------------------------------------------

function CourseLecturers({ courseId }: { courseId: string }) {
    const { t } = useTranslation();
    const { data: assigned = [], isLoading } = useCourseLecturers(courseId);
    const { data: allLecturers = [] } = useDirectoryLecturers();
    const assign = useAssignLecturerCourse();
    const unassign = useUnassignLecturerCourse();

    return (
        <AssignmentManager<Lecturer, LecturerWithCount>
            assignedHeading={t("directory.courses.assigned")}
            addHeading={t("directory.courses.assign")}
            searchPlaceholder={t("directory.lecturers.search")}
            assigned={assigned}
            pool={allLecturers}
            isLoading={isLoading}
            assigning={assign.isPending}
            assignedId={(l) => l.id}
            poolId={(l) => l.id}
            renderAssigned={(l) => l.name}
            renderPoolItem={(l) => l.name}
            poolSearchText={(l) => l.name}
            onAdd={(lecturerId) => assign.mutate({ lecturerId, courseId })}
            onRemove={(lecturerId) => unassign.mutate({ lecturerId, courseId })}
            emptyAssigned={t("directory.courses.emptyAssigned")}
            emptyPool={t("directory.courses.emptyPool")}
        />
    );
}

// ---------------------------------------------------------------------------
// Create / edit form
// ---------------------------------------------------------------------------

function CourseFormDialog({
    course, majors, onClose,
}: {
    course: Course | null;
    majors: { id: string; name: string; nameHe?: string | null; nameAr?: string | null }[];
    onClose: () => void;
}) {
    const { t } = useTranslation();
    const { name: localName } = useLocalizedName();
    // Mounted fresh per course (parent passes a key), so init directly from props.
    const [code, setCode] = useState(course?.code ?? "");
    const [name, setName] = useState(course?.name ?? "");
    const [translations, setTranslations] = useState(() => translationsOf(course));
    const [majorId, setMajorId] = useState(course?.majorId ?? "");
    const [yearId, setYearId] = useState(course?.yearId ?? 1);
    const [semester, setSemester] = useState(course?.semester ?? 1);
    const [selectedLecturerIds, setSelectedLecturerIds] = useState<string[]>([]);
    const [lecturerSearch, setLecturerSearch] = useState("");

    const createCourse = useCreateCourse();
    const updateCourse = useUpdateCourse();
    const { data: allLecturers = [] } = useDirectoryLecturers();
    const { data: assignedLecturers = [] } = useCourseLecturers(course?.id);
    const saving = createCourse.isPending || updateCourse.isPending;

    // Pre-fill assigned lecturers when editing.
    const initializedRef = useRef(false);
    useEffect(() => {
        if (course && assignedLecturers.length > 0 && !initializedRef.current) {
            setSelectedLecturerIds(assignedLecturers.map((l) => l.id));
            initializedRef.current = true;
        }
    }, [course, assignedLecturers]);

    const toggleLecturer = (id: string) => {
        setSelectedLecturerIds((prev) =>
            prev.includes(id) ? prev.filter((lid) => lid !== id) : [...prev, id]
        );
    };

    // Memoize filtered list and lookup map to avoid recomputing on unrelated state changes.
    const filteredLecturers = useMemo(
        () => allLecturers.filter((l) => l.name.toLowerCase().includes(lecturerSearch.toLowerCase())),
        [allLecturers, lecturerSearch],
    );
    const lecturerMap = useMemo(
        () => new Map(allLecturers.map((l) => [l.id, l])),
        [allLecturers],
    );

    const handleSave = () => {
        if (!code.trim() || !name.trim()) { toast.error(t("directory.courses.codeNameRequired")); return; }
        if (!majorId) { toast.error(t("directory.courses.selectMajor")); return; }
        if (selectedLecturerIds.length === 0) { toast.error(t("directory.courses.lecturerRequired")); return; }
        const payload: CourseInput = {
            code: code.trim(), name: name.trim(), ...translationsPayload(translations),
            majorId, yearId, semester, lecturerIds: selectedLecturerIds,
        };
        if (course) {
            updateCourse.mutate({ id: course.id, data: payload }, { onSuccess: onClose });
        } else {
            createCourse.mutate(payload, { onSuccess: onClose });
        }
    };

    return (
        <Dialog open onOpenChange={(o) => !o && onClose()}>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>{course ? t("directory.courses.editTitle") : t("directory.courses.newTitle")}</DialogTitle>
                    <DialogDescription>
                        {course ? t("directory.courses.editBody") : t("directory.courses.newBody")}
                    </DialogDescription>
                </DialogHeader>
                <form
                    onSubmit={(e) => { e.preventDefault(); handleSave(); }}
                    className="space-y-4 py-2"
                >
                    <div className="grid grid-cols-1 sm:grid-cols-[140px_1fr] gap-3">
                        <div className="space-y-1.5">
                            <Label htmlFor="course-code">{t("directory.courses.code")} <span className="text-destructive-ink">*</span></Label>
                            <Input id="course-code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="CS101" required aria-required="true" />
                        </div>
                        <div className="space-y-1.5">
                            <Label htmlFor="course-name">{t("directory.translations.en")} <span className="text-destructive-ink">*</span></Label>
                            <Input id="course-name" value={name} onChange={(e) => setName(e.target.value)} placeholder={t("directory.courses.namePlaceholder")} required aria-required="true" />
                        </div>
                    </div>
                    <TranslatedNameFields value={translations} onChange={setTranslations} />
                    <div className="space-y-1.5">
                        <Label>{t("courses.filters.major")} <span className="text-destructive-ink">*</span></Label>
                        <Select value={majorId} onValueChange={setMajorId} aria-required="true">
                            <SelectTrigger>
                                <SelectValue>
                                    <span className={`truncate ${majorId ? "" : "text-muted-foreground"}`}>
                                        {majorId
                                            ? localName(majors.find((m) => m.id === majorId)) ?? t("directory.courses.selectMajor")
                                            : t("directory.courses.selectMajor")}
                                    </span>
                                </SelectValue>
                            </SelectTrigger>
                            <SelectContent>
                                {majors.map((m) => <SelectItem key={m.id} value={m.id}>{localName(m)}</SelectItem>)}
                            </SelectContent>
                        </Select>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                        <div className="space-y-1.5">
                            <Label>{t("courses.filters.year")} <span className="text-destructive-ink">*</span></Label>
                            <Select value={String(yearId)} onValueChange={(v) => setYearId(Number(v))} aria-required="true">
                                <SelectTrigger><SelectValue>{t("catalog.yearN", { n: yearId })}</SelectValue></SelectTrigger>
                                <SelectContent>
                                    {ACADEMIC_YEARS.map((y) => <SelectItem key={y} value={String(y)}>{t("catalog.yearN", { n: y })}</SelectItem>)}
                                </SelectContent>
                            </Select>
                        </div>
                        <div className="space-y-1.5">
                            <Label>{t("courses.filters.semester")} <span className="text-destructive-ink">*</span></Label>
                            <Select value={String(semester)} onValueChange={(v) => setSemester(Number(v))} aria-required="true">
                                <SelectTrigger><SelectValue>{t(`catalog.semesters.${semester}`, { defaultValue: "—" })}</SelectValue></SelectTrigger>
                                <SelectContent>
                                    {Object.keys(SEMESTER_LABELS).map((val) => (
                                        <SelectItem key={val} value={val}>{t(`catalog.semesters.${val}`)}</SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                    </div>
                    {/* Lecturer multi-select */}
                    <div className="space-y-1.5">
                        <Label>{t("directory.lecturers.title")} <span className="text-destructive-ink">*</span></Label>
                        {selectedLecturerIds.length > 0 && (
                            <div className="flex flex-wrap gap-1.5 mb-1.5">
                                {selectedLecturerIds.map((id) => {
                                    const lecturer = lecturerMap.get(id);
                                    return (
                                        <span
                                            key={id}
                                            className="inline-flex items-center gap-1 rounded-md bg-primary/10 text-primary-ink px-2 py-0.5 text-[12px] font-medium"
                                        >
                                            {lecturer?.name ?? id}
                                            <button
                                                type="button"
                                                onClick={() => toggleLecturer(id)}
                                                className="text-primary-ink/60 hover:text-primary-ink ms-0.5 min-w-[24px] min-h-[24px] inline-flex items-center justify-center"
                                                aria-label={t("directory.removeX", { name: lecturer?.name ?? "" })}
                                            >
                                                ×
                                            </button>
                                        </span>
                                    );
                                })}
                            </div>
                        )}
                        <Input
                            placeholder={t("directory.lecturers.search")}
                            value={lecturerSearch}
                            onChange={(e) => setLecturerSearch(e.target.value)}
                            className="mb-1"
                            aria-label={t("directory.lecturers.search")}
                        />
                        <div
                            className="max-h-[160px] overflow-y-auto rounded-md border border-border p-1.5 space-y-0.5"
                            role="listbox"
                            aria-label={t("directory.courses.availableLecturers")}
                            aria-multiselectable="true"
                        >
                            {allLecturers.length === 0 ? (
                                <p className="text-[12px] text-muted-foreground px-2 py-3 text-center">
                                    {t("directory.courses.emptyPool")}
                                </p>
                            ) : filteredLecturers.length === 0 ? (
                                <p className="text-[12px] text-muted-foreground px-2 py-3 text-center">
                                    {t("directory.lecturers.noMatch", { search: lecturerSearch })}
                                </p>
                            ) : (
                                filteredLecturers.map((l) => {
                                    const isSelected = selectedLecturerIds.includes(l.id);
                                    return (
                                        <button
                                            key={l.id}
                                            type="button"
                                            role="option"
                                            aria-selected={isSelected}
                                            onClick={() => toggleLecturer(l.id)}
                                            className={`w-full flex items-center gap-2.5 rounded-md px-2 py-2.5 min-h-[44px] text-[13px] text-start transition-colors ${
                                                isSelected
                                                    ? "bg-primary/10 text-primary-ink font-medium"
                                                    : "text-foreground hover:bg-muted"
                                            }`}
                                        >
                                            <Checkbox
                                                checked={isSelected}
                                                tabIndex={-1}
                                                aria-hidden="true"
                                                className="pointer-events-none"
                                            />
                                            {l.name}
                                        </button>
                                    );
                                })
                            )}
                        </div>
                        <p className="text-xs text-muted-foreground">
                            {selectedLecturerIds.length === 0
                                ? t("directory.courses.lecturerRequired")
                                : t("directory.courses.lecturersSelected", { count: selectedLecturerIds.length })}
                        </p>
                    </div>
                    <DialogFooter>
                        <Button type="button" variant="outline" onClick={onClose}>{t("common.cancel")}</Button>
                        <Button type="submit" disabled={saving}>
                            {course ? t("directory.saveChanges") : t("directory.courses.create")}
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}

