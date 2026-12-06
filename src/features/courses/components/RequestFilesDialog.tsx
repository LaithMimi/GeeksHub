import {
    Dialog, DialogContent, DialogDescription, DialogFooter,
    DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useTranslation } from "react-i18next";

interface RequestFilesDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onConfirm: () => void;
    pending: boolean;
    /** Human label for what is being requested, e.g. "lecture notes", "past exams", "materials". */
    typeLabel: string;
}

/**
 * Yes/no confirm before broadcasting a materials request to the course cohort.
 */
export function RequestFilesDialog({
    open, onOpenChange, onConfirm, pending, typeLabel,
}: RequestFilesDialogProps) {
    const { t } = useTranslation();
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>{t("course.request.title", { type: typeLabel })}</DialogTitle>
                    <DialogDescription>
                        {t("course.request.body", { type: typeLabel })}
                    </DialogDescription>
                </DialogHeader>
                <DialogFooter>
                    <Button variant="outline" onClick={() => onOpenChange(false)}>{t("common.cancel")}</Button>
                    <Button onClick={onConfirm} disabled={pending}>
                        {pending ? t("common.sending") : t("course.request.confirm")}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
