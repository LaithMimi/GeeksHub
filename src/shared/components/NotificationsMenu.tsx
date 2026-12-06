/**
 * Header bell + dropdown of the signed-in user's in-app notifications.
 * Shared by every shell (AppShell, AdminShell, ModeratorShell) so staff see
 * their notifications on admin/moderator pages too.
 */

import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { Bell } from "lucide-react";
import {
    DropdownMenu, DropdownMenuContent, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
    useInAppNotifications, notificationTarget, type InAppNotification,
} from "@/shared/hooks/useInAppNotifications";

export function NotificationsMenu() {
    const { t, i18n } = useTranslation();
    const { notifications, unreadCount, markAllAsRead, markAsRead } = useInAppNotifications();
    const navigate = useNavigate();

    function openNotification(notif: InAppNotification) {
        if (!notif.read) markAsRead(notif.id);
        const target = notificationTarget(notif.link);
        if (target) navigate(target);
    }

    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <button
                    className="relative w-11 h-11 sm:w-9 sm:h-9 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground/70 hover:bg-foreground/5 transition-colors"
                    aria-label={t("notifications.title")}
                >
                    <Bell className="h-5 w-5 sm:h-4 sm:w-4" aria-hidden="true" />
                    {unreadCount > 0 && (
                        <span
                            data-testid="notifications-unread-dot"
                            className="absolute top-2 end-2 sm:top-1.5 sm:end-1.5 h-2 w-2 rounded-full bg-red-500 ring-2 ring-background"
                        />
                    )}
                </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent className="w-80 p-0" align="end">
                <div className="flex items-center justify-between px-4 py-3 border-b border-border">
                    <p className="text-sm font-semibold text-foreground">{t("notifications.title")}</p>
                    {unreadCount > 0 && (
                        <button onClick={() => markAllAsRead()} className="text-xs text-blue-500 hover:text-blue-400">
                            {t("notifications.markAllRead")}
                        </button>
                    )}
                </div>
                <div className="max-h-[300px] overflow-y-auto">
                    {notifications.length === 0 ? (
                        <div className="p-4 text-center text-sm text-muted-foreground">
                            {t("notifications.empty")}
                        </div>
                    ) : (
                        notifications.map(notif => (
                            <div
                                key={notif.id}
                                className={`px-4 py-3 border-b border-border last:border-0 hover:bg-foreground/5 transition-colors cursor-pointer ${notif.read ? "opacity-60" : "bg-blue-500/5"}`}
                                onClick={() => openNotification(notif)}
                            >
                                <div className="flex items-start justify-between gap-2">
                                    <p className="text-sm font-medium text-foreground">{notif.title}</p>
                                    {!notif.read && <span className="h-2 w-2 mt-1.5 shrink-0 rounded-full bg-blue-500" />}
                                </div>
                                <p className="text-xs text-muted-foreground mt-1 line-clamp-2">{notif.message}</p>
                                <p className="text-[10px] text-muted-foreground/50 mt-2">
                                    {new Date(notif.createdAt).toLocaleTimeString(i18n.language, { hour: "2-digit", minute: "2-digit" })}
                                </p>
                            </div>
                        ))
                    )}
                </div>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
