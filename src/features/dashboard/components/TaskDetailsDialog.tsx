import { format } from "date-fns";
import { useTranslation } from "react-i18next";
import { useDateLocale } from "@/i18n/dateLocale";
import type { Task } from "@/features/dashboard/hooks/useTasks";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { formatHour } from "@/lib/utils";

interface TaskDetailsDialogProps {
    task: Task;
    onClose: () => void;
}

export default function TaskDetailsDialog({ task, onClose }: TaskDetailsDialogProps) {
    const { t } = useTranslation();
    const locale = useDateLocale();
    const endHour = task.startHour + task.duration;

    return (
        <Dialog open={true} onOpenChange={(open) => !open && onClose()}>
            <DialogContent className="w-full max-w-md bg-background/90 backdrop-blur-xl border-border sm:rounded-[24px] p-6 shadow-[0_0_60px_-15px_rgba(76,201,216,0.15)] text-foreground">
                <DialogHeader>
                    <DialogTitle className="text-xl font-display font-semibold tracking-tight text-foreground">
                        {t("dashboard.taskDetails.title")}
                    </DialogTitle>
                    <DialogDescription className="text-sm text-muted-foreground">
                        {t("dashboard.taskDetails.desc")}
                    </DialogDescription>
                </DialogHeader>

                <div className="space-y-4 mt-4">
                    <div>
                        <p className="text-[12px] text-muted-foreground uppercase tracking-[0.2em] mb-2">{t("dashboard.taskDetails.fieldTitle")}</p>
                        <p className="text-[16px] font-semibold text-foreground">{task.title}</p>
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-1">
                            <p className="text-[12px] text-muted-foreground uppercase tracking-[0.2em]">{t("dashboard.taskDetails.date")}</p>
                            <p className="text-[14px] text-foreground">{format(new Date(task.date), "EEEE, MMM d yyyy", { locale })}</p>
                        </div>
                        <div className="space-y-1">
                            <p className="text-[12px] text-muted-foreground uppercase tracking-[0.2em]">{t("dashboard.taskDetails.time")}</p>
                            <p className="text-[14px] text-foreground">{formatHour(task.startHour)} – {formatHour(endHour)}</p>
                        </div>
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-1">
                            <p className="text-[12px] text-muted-foreground uppercase tracking-[0.2em]">{t("dashboard.taskDetails.priority")}</p>
                            <p className="text-[14px] text-foreground capitalize">{t(`dashboard.priority.${task.priority}`)}</p>
                        </div>
                        <div className="space-y-1">
                            <p className="text-[12px] text-muted-foreground uppercase tracking-[0.2em]">{t("dashboard.taskDetails.status")}</p>
                            <p className={`text-[14px] font-semibold ${task.completed ? 'text-emerald-400' : 'text-amber-400'}`}>
                                {task.completed ? t("dashboard.taskDetails.completed") : t("dashboard.taskDetails.pending")}
                            </p>
                        </div>
                    </div>

                    <div className="space-y-1">
                        <p className="text-[12px] text-muted-foreground uppercase tracking-[0.2em]">{t("dashboard.taskDetails.created")}</p>
                        <p className="text-[14px] text-foreground">{format(new Date(task.createdAt), "PPP p", { locale })}</p>
                    </div>
                </div>

                <DialogFooter className="mt-6">
                    <button
                        type="button"
                        onClick={onClose}
                        className="w-full rounded-xl bg-blue-600 text-white px-4 py-3 text-[14px] font-semibold transition-all hover:bg-blue-500"
                    >
                        {t("common.close")}
                    </button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
