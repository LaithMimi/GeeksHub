import { useTranslation } from "react-i18next";
import type { Task } from "@/features/dashboard/hooks/useTasks";

const CONFIG: Record<Task["priority"], { labelKey: string; className: string }> = {
    urgent: { labelKey: "dashboard.priority.urgent", className: "bg-red-500/20 text-red-400 border-red-500/20" },
    high:   { labelKey: "dashboard.priority.high",   className: "bg-amber-500/20 text-amber-400 border-amber-500/20" },
    normal: { labelKey: "dashboard.taskDetails.pending", className: "border-border text-muted-foreground/50" },
};

export function PriorityBadge({ priority }: { priority: Task["priority"] }) {
    const { t } = useTranslation();
    const { labelKey, className } = CONFIG[priority];
    return (
        <span className={`text-[10px] font-medium px-2 py-0.5 rounded-md border ${className}`}>
            {t(labelKey)}
        </span>
    );
}
