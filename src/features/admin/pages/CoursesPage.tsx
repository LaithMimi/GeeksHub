import { useState, useRef, useEffect, useMemo } from "react";
import {
    BookOpen, Plus, Pencil, Trash2, ChevronRight, ChevronDown, Loader2, Search, AlertTriangle,
} from "lucide-react";
import { toast } from "sonner";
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
import {
    useCreateCourse, useUpdateCourse, useDeleteCourse, useCourseLecturers,
    useDirectoryLecturers, useAssignLecturerCourse, useUnassignLecturerCourse, useUnstaffedCourses,
} from "@/features/directory/hooks/useDirectory";
import type { CourseInput, LecturerWithCount } from "@/features/directory/api/directoryService";
import type { Course, Lecturer } from "@/types/domain";

export default function CoursesPage() {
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

    const majorName = (id: string) => majors.find((m) => m.id === id)?.name ?? "—";

    const filtered = courses.filter((c) =>
        (!onlyUnstaffed || unstaffedIds.has(c.id)) &&
        (c.name.toLowerCase().includes(search.toLowerCase()) ||
         c.code.toLowerCase().includes(search.toLowerCase()))
    );

    const openCreate = () => { setEditing(null); setShowForm(true); };
    const openEdit = (course: Course) => { setEditing(course); setShowForm(true); };

    return (
        <div className="animate-fade-in pb-20">
            <div className="py-4 mb-6">
                <div className="flex items-center gap-3 mb-1">
                    <BookOpen className="h-5 w-5 text-blue-400" />
                    <h1 className="text-[28px] font-display font-bold text-foreground tracking-[-0.03em]">
                        Courses
                    </h1>
                </div>
                <p className="text-[13px] text-muted-foreground ms-8">
                    Create and maintain the course catalog. Expand a row to assign lecturers.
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
                            {unstaffed.length} {unstaffed.length === 1 ? "course has" : "courses have"} no lecturer
                        </p>
                        <p className="text-muted-foreground">
                            Students can't upload files to these courses until a lecturer is assigned. Expand a course to assign one.
                        </p>
                    </div>
                    <Button
                        size="sm"
                        variant={onlyUnstaffed ? "default" : "outline"}
                        onClick={() => setOnlyUnstaffed((v) => !v)}
                        aria-pressed={onlyUnstaffed}
                    >
                        {onlyUnstaffed ? "Show all" : "Show these"}
                    </Button>
                </div>
            )}

            {/* Toolbar */}
            <div className="flex gap-3 mb-5">
                <div className="relative flex-1">
                    <Search className="absolute start-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground/40 pointer-events-none" />
                    <Input
                        placeholder="Search courses…"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        className="pl-9"
                    />
                </div>
                <Button onClick={openCreate} className="gap-2">
                    <Plus className="h-4 w-4" /> New Course
                </Button>
            </div>

            {isLoading ? (
                <div className="flex justify-center py-16">
                    <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
                </div>
            ) : filtered.length === 0 ? (
                <p className="text-center text-muted-foreground py-12 text-[14px]">No courses found.</p>
            ) : (
                <div className="space-y-2">
                    {filtered.map((course) => (
                        <div key={course.id} className="liquid-glass-subtle rounded-xl overflow-hidden">
                            <div className="flex items-center gap-3 px-4 py-3.5">
                                <button
                                    onClick={() => setExpandedId(expandedId === course.id ? null : course.id)}
                                    className="text-muted-foreground hover:text-foreground transition-colors shrink-0"
                                    aria-label="Toggle lecturers"
                                >
                                    {expandedId === course.id
                                        ? <ChevronDown className="h-4 w-4" />
                                        : <ChevronRight className="h-4 w-4" />}
                                </button>
                                <div className="flex-1 min-w-0">
                                    <span className="text-[14px] font-semibold text-foreground">{course.name}</span>
                                    <span className="ms-2 text-[12px] text-muted-foreground">{course.code}</span>
                                    {unstaffedIds.has(course.id) && (
                                        <span className="ms-2 inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-400">
                                            <AlertTriangle className="h-3 w-3" /> No lecturer
                                        </span>
                                    )}
                                </div>
                                <span className="text-[11px] text-muted-foreground/60 shrink-0 hidden sm:inline">
                                    {majorName(course.majorId)} · Year {course.yearId} · {SEMESTER_LABELS[course.semester ?? 0] ?? "—"}
                                </span>
                                <button
                                    onClick={() => openEdit(course)}
                                    className="text-muted-foreground/50 hover:text-foreground transition-colors"
                                    aria-label={`Edit ${course.name}`}
                                >
                                    <Pencil className="h-4 w-4" />
                                </button>
                                <button
                                    onClick={() => setDeleting(course)}
                                    className="text-muted-foreground/50 hover:text-red-400 transition-colors"
                                    aria-label={`Delete ${course.name}`}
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
                        <DialogTitle>Delete course?</DialogTitle>
                        <DialogDescription>
                            This removes <strong>{deleting?.code} · {deleting?.name}</strong>.
                            Courses with materials or requests cannot be deleted.
                        </DialogDescription>
                    </DialogHeader>
                    <DialogFooter>
                        <Button variant="outline" onClick={() => setDeleting(null)}>Cancel</Button>
                        <Button
                            variant="destructive"
                            disabled={deleteCourse.isPending}
                            onClick={() => {
                                if (!deleting) return;
                                deleteCourse.mutate(deleting.id, { onSuccess: () => setDeleting(null) });
                            }}
                        >
                            Delete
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
    const { data: assigned = [], isLoading } = useCourseLecturers(courseId);
    const { data: allLecturers = [] } = useDirectoryLecturers();
    const assign = useAssignLecturerCourse();
    const unassign = useUnassignLecturerCourse();

    return (
        <AssignmentManager<Lecturer, LecturerWithCount>
            assignedHeading="Assigned lecturers"
            addHeading="Assign a lecturer"
            searchPlaceholder="Search lecturers…"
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
            emptyAssigned="No lecturers assigned yet."
            emptyPool="No lecturers exist yet — add them on the Lecturers page."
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
    majors: { id: string; name: string }[];
    onClose: () => void;
}) {
    // Mounted fresh per course (parent passes a key), so init directly from props.
    const [code, setCode] = useState(course?.code ?? "");
    const [name, setName] = useState(course?.name ?? "");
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
        if (!code.trim() || !name.trim()) { toast.error("Code and name are required"); return; }
        if (!majorId) { toast.error("Select a major"); return; }
        if (selectedLecturerIds.length === 0) { toast.error("Assign at least one lecturer"); return; }
        const payload: CourseInput = { code: code.trim(), name: name.trim(), majorId, yearId, semester, lecturerIds: selectedLecturerIds };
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
                    <DialogTitle>{course ? "Edit course" : "New course"}</DialogTitle>
                    <DialogDescription>
                        {course ? "Update the course details." : "Add a course to the catalog."}
                    </DialogDescription>
                </DialogHeader>
                <form
                    onSubmit={(e) => { e.preventDefault(); handleSave(); }}
                    className="space-y-4 py-2"
                >
                    <div className="grid grid-cols-1 sm:grid-cols-[140px_1fr] gap-3">
                        <div className="space-y-1.5">
                            <Label htmlFor="course-code">Code <span className="text-destructive">*</span></Label>
                            <Input id="course-code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="CS101" required aria-required="true" />
                        </div>
                        <div className="space-y-1.5">
                            <Label htmlFor="course-name">Name <span className="text-destructive">*</span></Label>
                            <Input id="course-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Intro to Programming" required aria-required="true" />
                        </div>
                    </div>
                    <div className="space-y-1.5">
                        <Label>Major <span className="text-destructive">*</span></Label>
                        <Select value={majorId} onValueChange={setMajorId} aria-required="true">
                            <SelectTrigger>
                                <SelectValue>
                                    <span className={`truncate ${majorId ? "" : "text-muted-foreground"}`}>
                                        {majorId
                                            ? majors.find((m) => m.id === majorId)?.name ?? "Select a major"
                                            : "Select a major"}
                                    </span>
                                </SelectValue>
                            </SelectTrigger>
                            <SelectContent>
                                {majors.map((m) => <SelectItem key={m.id} value={m.id}>{m.name}</SelectItem>)}
                            </SelectContent>
                        </Select>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                        <div className="space-y-1.5">
                            <Label>Year <span className="text-destructive">*</span></Label>
                            <Select value={String(yearId)} onValueChange={(v) => setYearId(Number(v))} aria-required="true">
                                <SelectTrigger><SelectValue>Year {yearId}</SelectValue></SelectTrigger>
                                <SelectContent>
                                    {ACADEMIC_YEARS.map((y) => <SelectItem key={y} value={String(y)}>Year {y}</SelectItem>)}
                                </SelectContent>
                            </Select>
                        </div>
                        <div className="space-y-1.5">
                            <Label>Semester <span className="text-destructive">*</span></Label>
                            <Select value={String(semester)} onValueChange={(v) => setSemester(Number(v))} aria-required="true">
                                <SelectTrigger><SelectValue>{SEMESTER_LABELS[semester] ?? "—"}</SelectValue></SelectTrigger>
                                <SelectContent>
                                    {Object.entries(SEMESTER_LABELS).map(([val, lbl]) => (
                                        <SelectItem key={val} value={val}>{lbl}</SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                    </div>
                    {/* Lecturer multi-select */}
                    <div className="space-y-1.5">
                        <Label>Lecturers <span className="text-destructive">*</span></Label>
                        {selectedLecturerIds.length > 0 && (
                            <div className="flex flex-wrap gap-1.5 mb-1.5">
                                {selectedLecturerIds.map((id) => {
                                    const lecturer = lecturerMap.get(id);
                                    return (
                                        <span
                                            key={id}
                                            className="inline-flex items-center gap-1 rounded-md bg-primary/10 text-primary px-2 py-0.5 text-[12px] font-medium"
                                        >
                                            {lecturer?.name ?? id}
                                            <button
                                                type="button"
                                                onClick={() => toggleLecturer(id)}
                                                className="text-primary/60 hover:text-primary ms-0.5 min-w-[24px] min-h-[24px] inline-flex items-center justify-center"
                                                aria-label={`Remove ${lecturer?.name ?? "lecturer"}`}
                                            >
                                                ×
                                            </button>
                                        </span>
                                    );
                                })}
                            </div>
                        )}
                        <Input
                            placeholder="Search lecturers…"
                            value={lecturerSearch}
                            onChange={(e) => setLecturerSearch(e.target.value)}
                            className="mb-1"
                            aria-label="Search lecturers"
                        />
                        <div
                            className="max-h-[160px] overflow-y-auto rounded-md border border-border p-1.5 space-y-0.5"
                            role="listbox"
                            aria-label="Available lecturers"
                            aria-multiselectable="true"
                        >
                            {allLecturers.length === 0 ? (
                                <p className="text-[12px] text-muted-foreground px-2 py-3 text-center">
                                    No lecturers yet — add them on the Lecturers page.
                                </p>
                            ) : filteredLecturers.length === 0 ? (
                                <p className="text-[12px] text-muted-foreground px-2 py-3 text-center">
                                    No lecturers match &ldquo;{lecturerSearch}&rdquo;.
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
                                                    ? "bg-primary/10 text-primary font-medium"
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
                        <p className="text-[11px] text-muted-foreground">
                            {selectedLecturerIds.length === 0
                                ? "Select at least one lecturer"
                                : `${selectedLecturerIds.length} lecturer${selectedLecturerIds.length > 1 ? "s" : ""} selected`}
                        </p>
                    </div>
                    <DialogFooter>
                        <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
                        <Button type="submit" disabled={saving}>
                            {course ? "Save changes" : "Create course"}
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}

