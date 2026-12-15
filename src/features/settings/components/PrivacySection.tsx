import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Download, Loader2, Trash2 } from "lucide-react";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DestructiveActionWarning } from "@/shared/components/errors/DestructiveActionWarning";
import { useAuth } from "@/features/auth/context/AuthContext";
import { ApiError } from "@/lib/apiClient";
import { useDeleteAccount, useExportMyData } from "../hooks/useAccount";

/**
 * Settings → Privacy: "Download my data" and "Delete account".
 * Rendered inside the page's GlassSection, so it only provides the rows.
 */
export function PrivacySection() {
    const { t } = useTranslation();
    const exportData = useExportMyData();
    const [deleteOpen, setDeleteOpen] = useState(false);

    const handleExport = () => {
        exportData.mutate(undefined, {
            onSuccess: () => toast.success(t("settings.privacy.export.success")),
            onError: (err) => toast.error(
                err instanceof ApiError && err.status === 429
                    ? t("settings.privacy.export.tooMany")
                    : t("settings.privacy.export.failed"),
            ),
        });
    };

    return (
        <>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-border">
                <div className="space-y-0.5 min-w-0">
                    <span className="text-[14px] font-medium text-foreground">{t("settings.privacy.export.label")}</span>
                    <p className="text-[12px] text-muted-foreground">{t("settings.privacy.export.desc")}</p>
                </div>
                <Button variant="outline" onClick={handleExport} disabled={exportData.isPending} className="shrink-0">
                    {exportData.isPending
                        ? <Loader2 className="h-4 w-4 me-2 animate-spin" aria-hidden="true" />
                        : <Download className="h-4 w-4 me-2" aria-hidden="true" />}
                    {exportData.isPending ? t("settings.privacy.export.downloading") : t("settings.privacy.export.button")}
                </Button>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-0.5 min-w-0">
                    <span className="text-[14px] font-medium text-destructive-ink">{t("settings.privacy.delete.label")}</span>
                    <p className="text-[12px] text-muted-foreground">{t("settings.privacy.delete.desc")}</p>
                </div>
                <Button variant="destructive" onClick={() => setDeleteOpen(true)} className="shrink-0">
                    <Trash2 className="h-4 w-4 me-2" aria-hidden="true" />
                    {t("settings.privacy.delete.button")}
                </Button>
            </div>

            <DeleteAccountDialog open={deleteOpen} onOpenChange={setDeleteOpen} />
        </>
    );
}

function DeleteAccountDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const { user, signOut } = useAuth();
    const deleteAccount = useDeleteAccount();
    const [value, setValue] = useState("");
    const [error, setError] = useState<string | null>(null);

    // Accounts without a GeeksHub password (non-`auth0|` identities) confirm by
    // typing their email; the server enforces the same rule.
    const usesEmail = user?.hasPassword === false;
    const pending = deleteAccount.isPending;

    const close = (next: boolean) => {
        if (pending) return; // don't abandon an in-flight delete
        onOpenChange(next);
        if (!next) {
            setValue("");
            setError(null);
        }
    };

    const errorMessage = (err: unknown): string => {
        if (err instanceof ApiError) {
            if (err.status === 403) return usesEmail ? t("settings.privacy.delete.wrongEmail") : t("settings.privacy.delete.wrongPassword");
            if (err.status === 409) return t("settings.privacy.delete.lastStaff");
            if (err.status === 429) return t("settings.privacy.delete.tooMany");
        }
        return t("settings.privacy.delete.failed");
    };

    const handleSubmit = (e: FormEvent) => {
        e.preventDefault();
        if (!value.trim() || pending) return;
        setError(null);
        deleteAccount.mutate(usesEmail ? { email: value.trim() } : { password: value }, {
            onSuccess: async () => {
                toast.success(t("settings.privacy.delete.success"));
                await signOut();
                navigate("/auth", { replace: true });
            },
            onError: (err) => setError(errorMessage(err)),
        });
    };

    const fieldId = usesEmail ? "delete-account-email" : "delete-account-password";

    return (
        <Dialog open={open} onOpenChange={close}>
            <DialogContent className="sm:max-w-md">
                <form onSubmit={handleSubmit} className="space-y-4">
                    <DialogHeader>
                        <DialogTitle>{t("settings.privacy.delete.dialogTitle")}</DialogTitle>
                        <DialogDescription>{t("settings.privacy.delete.dialogDesc")}</DialogDescription>
                    </DialogHeader>

                    <DestructiveActionWarning>{t("settings.privacy.delete.whatGoes")}</DestructiveActionWarning>
                    <p className="text-[12px] text-muted-foreground">{t("settings.privacy.delete.exportHint")}</p>

                    <div className="space-y-2">
                        <Label htmlFor={fieldId}>
                            {usesEmail ? t("settings.privacy.delete.emailLabel") : t("settings.privacy.delete.passwordLabel")}
                        </Label>
                        {usesEmail ? (
                            <Input
                                id={fieldId}
                                type="email"
                                dir="ltr"
                                autoComplete="off"
                                value={value}
                                onChange={(e) => setValue(e.target.value)}
                                aria-describedby={`${fieldId}-hint`}
                                aria-invalid={error ? true : undefined}
                                disabled={pending}
                            />
                        ) : (
                            <Input
                                id={fieldId}
                                type="password"
                                autoComplete="current-password"
                                value={value}
                                onChange={(e) => setValue(e.target.value)}
                                aria-describedby={`${fieldId}-hint`}
                                aria-invalid={error ? true : undefined}
                                disabled={pending}
                            />
                        )}
                        <p id={`${fieldId}-hint`} className="text-[12px] text-muted-foreground">
                            {usesEmail
                                ? t("settings.privacy.delete.emailHint", { email: user?.email ?? "" })
                                : t("settings.privacy.delete.passwordHint")}
                        </p>
                        {error && <p role="alert" className="text-[12px] text-destructive-ink">{error}</p>}
                    </div>

                    <DialogFooter className="gap-2 sm:gap-0">
                        <Button type="button" variant="outline" onClick={() => close(false)} disabled={pending}>
                            {t("common.cancel")}
                        </Button>
                        <Button type="submit" variant="destructive" disabled={!value.trim() || pending}>
                            {pending && <Loader2 className="h-4 w-4 me-2 animate-spin" aria-hidden="true" />}
                            {pending ? t("settings.privacy.delete.deleting") : t("settings.privacy.delete.confirm")}
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}
