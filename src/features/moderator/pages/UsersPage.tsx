import { useEffect, useMemo, useState } from "react";

import type { ColumnDef } from "@tanstack/react-table";
import { Users, Pencil, Trash2, Search, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Trans, useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { DataTable } from "@/components/ui/data-table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
    Dialog, DialogContent, DialogDescription, DialogFooter,
    DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
    Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { useDebounce } from "@/shared/hooks/useDebounce";
import { useMajors } from "@/features/courses/hooks/useCatalog";
import {
    useDirectoryUsers, useUpdateUser, useDeleteUser,
} from "@/features/directory/hooks/useDirectory";
import type { DirectoryUser } from "@/features/directory/api/directoryService";
import type { Role } from "@/types/domain";
import { useLocalizedName } from "@/i18n/catalogName";

const ROLES: Role[] = ["STUDENT", "MODERATOR", "ADMIN"];

// Localized role name for display (value stays uppercase for the backend).
const roleLabel = (t: TFunction, r: Role) => t(`directory.roles.${r}`);

const roleBadgeClass: Record<Role, string> = {
    STUDENT: "border-blue-500/30 text-blue-300",
    MODERATOR: "border-amber-500/30 text-amber-300",
    ADMIN: "border-emerald-500/30 text-emerald-300",
};

const ALL = "__all__";

// Plan filter values -> locale keys.
const SUBSCRIPTION_FILTERS: Record<string, string> = {
    [ALL]: "directory.users.allPlans",
    subscribed: "directory.users.planSubscribed",
    free: "directory.users.planFree",
};

// Staff get AI regardless (server/utils/auth_utils.py has_ai_access); the flag only matters for students.
const isStaff = (r: Role) => r === "ADMIN" || r === "MODERATOR";

export default function UsersPage() {
    const { t, i18n } = useTranslation();
    const { name: localName, pick } = useLocalizedName();
    const [search, setSearch] = useState("");
    const [roleFilter, setRoleFilter] = useState<string>(ALL);
    const [majorFilter, setMajorFilter] = useState<string>(ALL);
    const [subscriptionFilter, setSubscriptionFilter] = useState<string>(ALL);
    const debouncedSearch = useDebounce(search, 300);

    const [editing, setEditing] = useState<DirectoryUser | null>(null);
    const [deleting, setDeleting] = useState<DirectoryUser | null>(null);

    const { data: majors = [] } = useMajors();
    const { data: users = [], isLoading } = useDirectoryUsers({
        search: debouncedSearch || undefined,
        role: roleFilter === ALL ? undefined : roleFilter,
        majorId: majorFilter === ALL ? undefined : majorFilter,
        subscription: subscriptionFilter === ALL ? undefined : subscriptionFilter,
    });

    const updateUser = useUpdateUser();
    const deleteUser = useDeleteUser();

    const columns = useMemo<ColumnDef<DirectoryUser>[]>(() => [
        { accessorKey: "name", header: t("directory.name") },
        { accessorKey: "email", header: t("directory.users.email"), cell: ({ row }) => <span dir="ltr">{row.original.email}</span> },
        {
            accessorKey: "role",
            header: t("directory.users.role"),
            cell: ({ row }) => {
                const role = row.original.role;
                return (
                    <Badge variant="outline" className={`text-[10px] uppercase tracking-wider ${roleBadgeClass[role]}`}>
                        {roleLabel(t, role)}
                    </Badge>
                );
            },
        },
        {
            accessorKey: "majorName",
            header: t("courses.filters.major"),
            cell: ({ row }) => row.original.majorName
                ? <span dir="auto">{pick(row.original.majorName, row.original.majorNameHe, row.original.majorNameAr)}</span>
                : <span className="text-muted-foreground/50">—</span>,
        },
        {
            accessorKey: "isSubscribed",
            header: t("directory.users.plan"),
            cell: ({ row }) => row.original.isSubscribed ? (
                <Badge variant="outline" className="text-[10px] uppercase tracking-wider gap-1 border-violet-500/30 text-violet-300">
                    <Sparkles className="h-3 w-3" />{t("directory.users.planSubscribed")}
                </Badge>
            ) : isStaff(row.original.role) ? (
                <span className="text-[12px] text-muted-foreground">{t("directory.users.planStaff")}</span>
            ) : (
                <span className="text-[12px] text-muted-foreground/50">{t("directory.users.planFree")}</span>
            ),
        },
        { accessorKey: "totalPoints", header: t("directory.users.xp") },
        {
            accessorKey: "createdAt",
            header: t("directory.users.joined"),
            cell: ({ row }) => new Date(row.original.createdAt).toLocaleDateString(i18n.language),
        },
        {
            id: "actions",
            header: "",
            cell: ({ row }) => (
                <div className="flex items-center justify-end gap-1">
                    <Button
                        variant="ghost" size="icon" className="h-8 w-8"
                        onClick={(e) => { e.stopPropagation(); setEditing(row.original); }}
                        aria-label={t("directory.users.edit")}
                    >
                        <Pencil className="h-4 w-4" />
                    </Button>
                    <Button
                        variant="ghost" size="icon"
                        className="h-8 w-8 text-red-400 hover:text-red-300"
                        onClick={(e) => { e.stopPropagation(); setDeleting(row.original); }}
                        aria-label={t("directory.users.delete")}
                    >
                        <Trash2 className="h-4 w-4" />
                    </Button>
                </div>
            ),
        },
    ], [t, i18n.language, pick]);

    return (
        <div className="animate-fade-in pb-20">
            {/* Header */}
            <div className="py-4 mb-6">
                <div className="flex items-center gap-3 mb-1">
                    <Users className="h-5 w-5 text-amber-400" />
                    <h1 className="text-[28px] font-display font-bold text-foreground tracking-[-0.03em]">
                        {t("directory.users.title")}
                    </h1>
                </div>
                <p className="text-[13px] text-muted-foreground ms-8">
                    {t("directory.users.subtitle")}
                </p>
            </div>

            {/* Toolbar */}
            <div className="flex flex-col sm:flex-row gap-3 mb-5">
                <div className="relative flex-1">
                    <Search className="absolute start-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground/40 pointer-events-none" />
                    <Input
                        placeholder={t("directory.users.search")}
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        className="ps-9"
                    />
                </div>
                <Select value={roleFilter} onValueChange={setRoleFilter}>
                    <SelectTrigger className="w-full sm:w-[160px]">
                        <SelectValue placeholder={t("directory.users.role")}>{roleFilter === ALL ? t("directory.users.allRoles") : roleLabel(t, roleFilter as Role)}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem value={ALL}>{t("directory.users.allRoles")}</SelectItem>
                        {ROLES.map((r) => <SelectItem key={r} value={r}>{roleLabel(t, r)}</SelectItem>)}
                    </SelectContent>
                </Select>
                <Select value={majorFilter} onValueChange={setMajorFilter}>
                    <SelectTrigger className="w-full sm:w-[200px]">
                        <SelectValue placeholder={t("courses.filters.major")}>
                            {majorFilter === ALL ? t("directory.users.allMajors") : (localName(majors.find((m) => m.id === majorFilter)) ?? t("directory.users.allMajors"))}
                        </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem value={ALL}>{t("directory.users.allMajors")}</SelectItem>
                        {majors.map((m) => <SelectItem key={m.id} value={m.id}>{localName(m)}</SelectItem>)}
                    </SelectContent>
                </Select>
                <Select value={subscriptionFilter} onValueChange={setSubscriptionFilter}>
                    <SelectTrigger className="w-full sm:w-[160px]">
                        <SelectValue placeholder={t("directory.users.plan")}>{t(SUBSCRIPTION_FILTERS[subscriptionFilter])}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                        {Object.entries(SUBSCRIPTION_FILTERS).map(([value, key]) => (
                            <SelectItem key={value} value={value}>{t(key)}</SelectItem>
                        ))}
                    </SelectContent>
                </Select>
            </div>

            {isLoading ? (
                <p className="text-center text-muted-foreground py-12 text-[14px]">{t("directory.users.loading")}</p>
            ) : (
                <DataTable columns={columns} data={users} pageSize={15} />
            )}

            <EditUserDialog
                user={editing}
                majors={majors}
                onClose={() => setEditing(null)}
                onSave={(data) => {
                    if (!editing) return;
                    updateUser.mutate(
                        { id: editing.id, data },
                        { onSuccess: () => setEditing(null) },
                    );
                }}
                saving={updateUser.isPending}
            />

            <Dialog open={!!deleting} onOpenChange={(open) => !open && setDeleting(null)}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>{t("directory.users.deleteTitle")}</DialogTitle>
                        <DialogDescription>
                            <Trans i18nKey="directory.users.deleteBody" values={{ name: deleting?.name ?? "", email: deleting?.email ?? "" }} components={{ strong: <strong />, email: <bdi dir="ltr" /> }} />
                        </DialogDescription>
                    </DialogHeader>
                    <DialogFooter>
                        <Button variant="outline" onClick={() => setDeleting(null)}>{t("common.cancel")}</Button>
                        <Button
                            variant="destructive"
                            disabled={deleteUser.isPending}
                            onClick={() => {
                                if (!deleting) return;
                                deleteUser.mutate(deleting.id, { onSuccess: () => setDeleting(null) });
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
// Edit dialog
// ---------------------------------------------------------------------------

function EditUserDialog({
    user, majors, onClose, onSave, saving,
}: {
    user: DirectoryUser | null;
    majors: { id: string; name: string }[];
    onClose: () => void;
    onSave: (data: { name: string; majorId?: string | null; role: Role; isSubscribed: boolean }) => void;
    saving: boolean;
}) {
    const { t } = useTranslation();
    const { name: localName } = useLocalizedName();
    const [name, setName] = useState("");
    const [role, setRole] = useState<Role>("STUDENT");
    const [majorId, setMajorId] = useState<string>(ALL);
    const [isSubscribed, setIsSubscribed] = useState(false);

    // Re-seed local form state whenever a different user opens the dialog.
    useEffect(() => {
        if (user) {
            setName(user.name);
            setRole(user.role);
            setMajorId(user.majorId ?? ALL);
            setIsSubscribed(user.isSubscribed);
        }
    }, [user]);

    const handleSave = () => {
        if (!name.trim()) {
            toast.error(t("directory.nameRequired"));
            return;
        }
        onSave({
            name: name.trim(),
            role,
            // Send explicit null (not undefined) so "None" actually clears the major.
            majorId: majorId === ALL ? null : majorId,
            isSubscribed,
        });
    };

    return (
        <Dialog open={!!user} onOpenChange={(open) => !open && onClose()}>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>{t("directory.users.edit")}</DialogTitle>
                    <DialogDescription dir="ltr" className="text-start">{user?.email}</DialogDescription>
                </DialogHeader>
                <div className="space-y-4 py-2">
                    <div className="space-y-1.5">
                        <Label htmlFor="user-name">{t("directory.name")}</Label>
                        <Input id="user-name" value={name} onChange={(e) => setName(e.target.value)} />
                    </div>
                    <div className="space-y-1.5">
                        <Label>{t("directory.users.role")}</Label>
                        <Select value={role} onValueChange={(v) => setRole(v as Role)}>
                            <SelectTrigger><SelectValue>{roleLabel(t, role)}</SelectValue></SelectTrigger>
                            <SelectContent>
                                {ROLES.map((r) => <SelectItem key={r} value={r}>{roleLabel(t, r)}</SelectItem>)}
                            </SelectContent>
                        </Select>
                    </div>
                    <div className="space-y-1.5">
                        <Label>{t("courses.filters.major")}</Label>
                        <Select value={majorId} onValueChange={setMajorId}>
                            <SelectTrigger>
                                <SelectValue placeholder={t("common.none")}>
                                    {majorId === ALL ? t("common.none") : (localName(majors.find((m) => m.id === majorId)) ?? t("common.none"))}
                                </SelectValue>
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value={ALL}>{t("common.none")}</SelectItem>
                                {majors.map((m) => <SelectItem key={m.id} value={m.id}>{localName(m)}</SelectItem>)}
                            </SelectContent>
                        </Select>
                    </div>
                    <div className="flex items-start justify-between gap-4 rounded-lg border border-border p-3">
                        <div className="space-y-0.5">
                            <Label htmlFor="user-subscribed">{t("directory.users.subscription")}</Label>
                            <p className="text-[12px] text-muted-foreground">
                                {isStaff(role)
                                    ? t("directory.users.subscriptionStaffHint")
                                    : t("directory.users.subscriptionHint")}
                            </p>
                        </div>
                        <Switch id="user-subscribed" checked={isSubscribed} onCheckedChange={setIsSubscribed} />
                    </div>
                </div>
                <DialogFooter>
                    <Button variant="outline" onClick={onClose}>{t("common.cancel")}</Button>
                    <Button onClick={handleSave} disabled={saving}>{t("directory.saveChanges")}</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
