import { useState } from "react";
import {
    FileText, Pencil, Trash2, Loader2, Search,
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
import { useAdminFiles, useAdminDeleteFile, useAdminUpdateFile } from "@/features/admin/hooks/useAdminFiles";
import { useCourses, useTypes } from "@/features/courses/hooks/useCatalog";
import { useDirectoryLecturers } from "@/features/directory/hooks/useDirectory";
import type { File } from "@/types/domain";
import { Badge } from "@/components/ui/badge";
import { useLocalizedName } from "@/i18n/catalogName";

export default function FilesPage() {
    const { t } = useTranslation();
    const { name: localName } = useLocalizedName();
    const [search, setSearch] = useState("");
    const [editing, setEditing] = useState<File | null>(null);
    const [deleting, setDeleting] = useState<File | null>(null);

    const { data: files = [], isLoading } = useAdminFiles();
    const { data: courses = [] } = useCourses({});
    const { data: lecturers = [] } = useDirectoryLecturers();
    const { data: types = [] } = useTypes();
    const deleteFile = useAdminDeleteFile();

    const getCourseName = (id: string) => localName(courses.find((c) => c.id === id)) ?? t("directory.files.unknownCourse");
    const getLecturerName = (id: string) => localName(lecturers.find((l) => l.id === id)) ?? t("course.list.unknownLecturer");
    const getTypeName = (id: string) => types.find((ty) => ty.id === id)?.displayName ?? id;

    const filtered = files.filter((f) =>
        f.title.toLowerCase().includes(search.toLowerCase()) ||
        getCourseName(f.courseId).toLowerCase().includes(search.toLowerCase()) ||
        getLecturerName(f.lecturerId).toLowerCase().includes(search.toLowerCase())
    );

    const openEdit = (file: File) => setEditing(file);

    return (
        <div className="animate-fade-in pb-20">
            <div className="py-4 mb-6">
                <div className="flex items-center gap-3 mb-1">
                    <FileText className="h-5 w-5 text-blue-400" />
                    <h1 className="text-[28px] font-display font-bold text-foreground tracking-[-0.03em]">
                        {t("directory.files.title")}
                    </h1>
                </div>
                <p className="text-[13px] text-muted-foreground ms-8">
                    {t("directory.files.subtitle")}
                </p>
            </div>

            {/* Toolbar */}
            <div className="flex gap-3 mb-5">
                <div className="relative flex-1">
                    <Search className="absolute start-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground/70 pointer-events-none" />
                    <Input
                        placeholder={t("directory.files.search")}
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        className="ps-9"
                    />
                </div>
            </div>

            {isLoading ? (
                <div className="flex justify-center py-16">
                    <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
                </div>
            ) : filtered.length === 0 ? (
                <p className="text-center text-muted-foreground py-12 text-[14px]">{t("directory.files.empty")}</p>
            ) : (
                <div className="space-y-2">
                    {filtered.map((file) => (
                        <div key={file.id} className="liquid-glass-subtle rounded-xl overflow-hidden">
                            <div className="flex items-center gap-4 px-4 py-3.5">
                                <div className="flex-1 min-w-0">
                                    <span className="text-[14px] font-semibold text-foreground truncate block">{file.title}</span>
                                    <span className="text-[12px] text-muted-foreground truncate block mt-0.5">
                                        {getCourseName(file.courseId)} · {getLecturerName(file.lecturerId)}
                                    </span>
                                </div>
                                <div className="shrink-0 hidden sm:flex items-center gap-2">
                                    <Badge variant="outline" className="text-xs">
                                        {getTypeName(file.typeId)}
                                    </Badge>
                                </div>
                                <div className="shrink-0 flex items-center gap-2">
                                    <button
                                        onClick={() => openEdit(file)}
                                        className="w-8 h-8 flex items-center justify-center rounded-md text-muted-foreground hover:text-foreground hover:bg-foreground/5 transition-colors"
                                        aria-label={t("directory.editX", { name: file.title })}
                                    >
                                        <Pencil className="h-4 w-4" />
                                    </button>
                                    <button
                                        onClick={() => setDeleting(file)}
                                        className="w-8 h-8 flex items-center justify-center rounded-md text-muted-foreground hover:text-red-400 hover:bg-red-400/10 transition-colors"
                                        aria-label={t("directory.deleteX", { name: file.title })}
                                    >
                                        <Trash2 className="h-4 w-4" />
                                    </button>
                                </div>
                            </div>
                        </div>
                    ))}
                </div>
            )}

            {editing && (
                <EditFileModal
                    file={editing}
                    onClose={() => setEditing(null)}
                    courses={courses}
                    lecturers={lecturers}
                    types={types}
                />
            )}

            {/* Delete dialog */}
            <Dialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>{t("directory.files.deleteTitle")}</DialogTitle>
                        <DialogDescription>
                            <Trans i18nKey="directory.files.deleteBody" values={{ name: deleting?.title ?? "" }} components={{ strong: <strong /> }} />
                        </DialogDescription>
                    </DialogHeader>
                    <DialogFooter>
                        <Button variant="outline" onClick={() => setDeleting(null)}>{t("common.cancel")}</Button>
                        <Button
                            variant="destructive"
                            disabled={deleteFile.isPending}
                            onClick={() => {
                                if (!deleting) return;
                                deleteFile.mutate(deleting.id, { 
                                    onSuccess: () => {
                                        toast.success(t("directory.files.deleted"));
                                        setDeleting(null);
                                    },
                                    onError: () => toast.error(t("directory.files.deleteFailed"))
                                });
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
// Edit File Modal
// ---------------------------------------------------------------------------

function EditFileModal({
    file, onClose, courses, lecturers, types
}: {
    file: File;
    onClose: () => void;
    courses: { id: string; name: string; code: string }[];
    lecturers: { id: string; name: string }[];
    types: { id: string; displayName: string }[];
}) {
    const { t } = useTranslation();
    const { name: localName } = useLocalizedName();
    const [title, setTitle] = useState(file.title);
    const [courseId, setCourseId] = useState(file.courseId);
    const [lecturerId, setLecturerId] = useState(file.lecturerId);
    const [typeId, setTypeId] = useState(file.typeId);

    const updateFile = useAdminUpdateFile();
    const saving = updateFile.isPending;

    const handleSave = () => {
        if (!title.trim()) { toast.error(t("directory.files.titleRequired")); return; }
        if (!courseId) { toast.error(t("directory.files.courseRequired")); return; }
        if (!lecturerId) { toast.error(t("directory.files.lecturerRequired")); return; }
        if (!typeId) { toast.error(t("directory.files.typeRequired")); return; }
        
        updateFile.mutate({ 
            id: file.id, 
            data: { title: title.trim(), courseId, lecturerId, typeId } 
        }, { 
            onSuccess: () => {
                toast.success(t("directory.files.updated"));
                onClose();
            },
            onError: () => toast.error(t("directory.files.updateFailed"))
        });
    };

    return (
        <Dialog open onOpenChange={(o) => !o && onClose()}>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>{t("directory.files.editTitle")}</DialogTitle>
                    <DialogDescription>
                        {t("directory.files.editBody")}
                    </DialogDescription>
                </DialogHeader>
                <form
                    onSubmit={(e) => { e.preventDefault(); handleSave(); }}
                    className="space-y-4 py-2"
                >
                    <div className="space-y-1.5">
                        <Label htmlFor="file-title">{t("directory.files.fileTitle")} <span className="text-destructive-ink">*</span></Label>
                        <Input id="file-title" value={title} onChange={(e) => setTitle(e.target.value)} required aria-required="true" />
                    </div>
                    <div className="space-y-1.5">
                        <Label>{t("courses.filters.course")} <span className="text-destructive-ink">*</span></Label>
                        <Select value={courseId} onValueChange={setCourseId} aria-required="true">
                            <SelectTrigger>
                                <SelectValue placeholder={t("requestModal.course.placeholder")} />
                            </SelectTrigger>
                            <SelectContent>
                                {courses.map((c) => <SelectItem key={c.id} value={c.id}>{c.code} - {localName(c)}</SelectItem>)}
                            </SelectContent>
                        </Select>
                    </div>
                    <div className="space-y-1.5">
                        <Label>{t("courses.filters.lecturer")} <span className="text-destructive-ink">*</span></Label>
                        <Select value={lecturerId} onValueChange={setLecturerId} aria-required="true">
                            <SelectTrigger>
                                <SelectValue placeholder={t("directory.files.selectLecturer")} />
                            </SelectTrigger>
                            <SelectContent>
                                {lecturers.map((l) => <SelectItem key={l.id} value={l.id}>{localName(l)}</SelectItem>)}
                            </SelectContent>
                        </Select>
                    </div>
                    <div className="space-y-1.5">
                        <Label>{t("directory.files.materialType")} <span className="text-destructive-ink">*</span></Label>
                        <Select value={typeId} onValueChange={setTypeId} aria-required="true">
                            <SelectTrigger>
                                <SelectValue placeholder={t("directory.files.selectType")} />
                            </SelectTrigger>
                            <SelectContent>
                                {types.map((ty) => <SelectItem key={ty.id} value={ty.id}>{ty.displayName}</SelectItem>)}
                            </SelectContent>
                        </Select>
                    </div>
                    <DialogFooter>
                        <Button type="button" variant="outline" onClick={onClose}>{t("common.cancel")}</Button>
                        <Button type="submit" disabled={saving}>
                            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : t("directory.saveChanges")}
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}
