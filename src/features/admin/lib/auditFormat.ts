/**
 * Shared formatting for audit log entries: icon/colour per action, a localized
 * action label, and a one-sentence description. Used by the Audit Log page and
 * the moderator dashboard's staff-activity feed.
 */
import type { TFunction } from "i18next";
import {
    CheckCircle2, XCircle, Undo2, Pencil, Trash2, Settings2, ShieldCheck,
    Sparkles, Ban, Flag, UserCog, UserX,
} from "lucide-react";
import type { AuditLogEntry } from "@/types/domain";

/* ------------------------------------------------------------------ */
/* Action config                                                       */
/* ------------------------------------------------------------------ */

export const actionConfig: Record<string, {
    icon: typeof CheckCircle2;
    color: string;       // tailwind text color
    bgColor: string;     // tailwind bg color for icon circle
    badgeVariant: "default" | "secondary" | "destructive" | "outline";
}> = {
    approve:      { icon: CheckCircle2, color: "text-emerald-400", bgColor: "bg-emerald-500/15", badgeVariant: "default" },
    reject:       { icon: XCircle,      color: "text-red-400",     bgColor: "bg-red-500/15",     badgeVariant: "destructive" },
    bulk_approve: { icon: CheckCircle2, color: "text-emerald-400", bgColor: "bg-emerald-500/15", badgeVariant: "default" },
    bulk_reject:  { icon: XCircle,      color: "text-red-400",     bgColor: "bg-red-500/15",     badgeVariant: "destructive" },
    withdraw:     { icon: Undo2,        color: "text-amber-400",   bgColor: "bg-amber-500/15",   badgeVariant: "secondary" },
    undo_approve: { icon: Undo2,        color: "text-slate-400",   bgColor: "bg-slate-500/15",   badgeVariant: "outline" },
    undo_reject:  { icon: Undo2,        color: "text-slate-400",   bgColor: "bg-slate-500/15",   badgeVariant: "outline" },
    rename:       { icon: Pencil,       color: "text-blue-400",    bgColor: "bg-blue-500/15",    badgeVariant: "secondary" },
    Update:       { icon: Settings2,    color: "text-blue-400",    bgColor: "bg-blue-500/15",    badgeVariant: "secondary" },
    Delete:       { icon: Trash2,       color: "text-red-400",     bgColor: "bg-red-500/15",     badgeVariant: "destructive" },
    grant_subscription:  { icon: Sparkles, color: "text-violet-400", bgColor: "bg-violet-500/15", badgeVariant: "secondary" },
    revoke_subscription: { icon: Ban,      color: "text-slate-400",  bgColor: "bg-slate-500/15",  badgeVariant: "outline" },
    resolve_report:      { icon: Flag,     color: "text-emerald-400", bgColor: "bg-emerald-500/15", badgeVariant: "default" },
    dismiss_report:      { icon: Flag,     color: "text-slate-400",  bgColor: "bg-slate-500/15",  badgeVariant: "outline" },
    change_role:         { icon: UserCog,  color: "text-amber-400",  bgColor: "bg-amber-500/15",  badgeVariant: "secondary" },
    delete_user:         { icon: UserX,    color: "text-red-400",    bgColor: "bg-red-500/15",    badgeVariant: "destructive" },
};

export const fallbackConfig = { icon: ShieldCheck, color: "text-muted-foreground", bgColor: "bg-muted/50", badgeVariant: "outline" as const };

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

/** Localized label for an action (falls back to the raw action name). */
export function actionLabel(t: TFunction, action: string): string {
    return t(`audit.actions.${action}`, { defaultValue: t("audit.actions.fallback") });
}

/** Build a human-readable sentence from a log entry. */
export function buildDescription(t: TFunction, log: AuditLogEntry): string {
    const meta = log.metaData ?? {};
    const target = meta.targetName ?? t("audit.aFile");
    const actor = log.actorName ?? t("audit.anAdmin");
    const reason = meta.reason || meta.note;
    const opts = { actor, target, reason, from: meta.from, to: meta.to };

    switch (log.action) {
        case "reject":
            return reason ? t("audit.desc.rejectReason", opts) : t("audit.desc.reject", opts);
        case "rename":
            return meta.from && meta.to ? t("audit.desc.renameFromTo", opts) : t("audit.desc.rename", opts);
        case "approve":
        case "bulk_approve":
        case "bulk_reject":
        case "withdraw":
        case "undo_approve":
        case "undo_reject":
        case "Update":
        case "Delete":
        case "resolve_report":
        case "dismiss_report":
            return t(`audit.desc.${log.action}`, opts);
        case "grant_subscription":
        case "revoke_subscription":
            return t(`audit.desc.${log.action}`, { ...opts, target: meta.targetName ?? t("audit.aUser") });
        case "change_role":
            return t("audit.desc.change_role", {
                ...opts,
                target: meta.targetName ?? t("audit.aUser"),
                from: meta.from ? t(`directory.roles.${meta.from}`) : "?",
                to: meta.to ? t(`directory.roles.${meta.to}`) : "?",
            });
        case "delete_user":
            return t("audit.desc.delete_user", { ...opts, target: meta.targetName ?? t("audit.aUser") });
        default:
            return t("audit.desc.other", { ...opts, action: log.action });
    }
}
