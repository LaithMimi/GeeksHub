/**
 * ============================================================================
 * MODERATOR SHELL / LAYOUT
 * ============================================================================
 *
 * Mirrors AdminShell's Liquid Glass design with moderator-specific navigation
 * for directory management (users, lecturers, courses).
 *
 * Uses its own localStorage key ("moderator_sidebar_collapsed") and an amber
 * accent badge to distinguish it from the red Admin shell.
 * ============================================================================
 */

import { Fragment, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLanguage } from "@/shared/hooks/useLanguage";
import { useAuth } from "@/features/auth/context/AuthContext";
import {
    LayoutDashboard, Users, MessageSquare, ClipboardList, Flag, FileSearch,
    Search,
    PanelLeftClose, PanelLeftOpen, Menu, Settings, ArrowLeft,
} from "lucide-react";
import BrandLogo from "@/shared/components/BrandLogo";
import { Sheet, SheetContent, SheetTrigger, SheetTitle } from "@/components/ui/sheet";
import { Link, Outlet, useLocation } from "react-router-dom";
import {
    Breadcrumb, BreadcrumbItem, BreadcrumbLink,
    BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import {
    DropdownMenu, DropdownMenuContent, DropdownMenuItem,
    DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
    Tooltip, TooltipContent, TooltipProvider, TooltipTrigger,
} from "@/components/ui/tooltip";
import { CommandPalette } from "@/shared/components/CommandPalette";
import { NotificationsMenu } from "@/shared/components/NotificationsMenu";
import { isMac } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { useFeedbackWidget } from "@/features/feedback/context/FeedbackContext";
import { brand } from "@/config/brand";

// -- Static config -------------------------------------------------------------

// Moderators inherit admin work, so the moderation pages are one click away
// (they open in the admin shell).
const modNavItems = [
    { section: "adminNav.directory", labelKey: "adminNav.overview", icon: LayoutDashboard, href: "/moderator" },
    { section: "adminNav.directory", labelKey: "adminNav.users", icon: Users, href: "/moderator/users" },
    { section: "adminNav.directory", labelKey: "adminNav.feedback", icon: MessageSquare, href: "/moderator/feedback" },
    { section: "adminNav.moderation", labelKey: "adminNav.queue", icon: ClipboardList, href: "/admin/requests" },
    { section: "adminNav.moderation", labelKey: "adminNav.reports", icon: Flag, href: "/admin/reports" },
    { section: "adminNav.moderation", labelKey: "adminNav.audit", icon: FileSearch, href: "/admin/audit" },
];

const modLabelMap: Record<string, string> = {
    moderator: "breadcrumbs.moderator",
    users: "adminNav.users",
    feedback: "adminNav.feedback",
};

// -- Moderator Breadcrumbs -----------------------------------------------------

const ModeratorBreadcrumbs = () => {
    const { t } = useTranslation();
    const location = useLocation();
    const pathnames = location.pathname.split("/").filter((x) => x);

    return (
        <Breadcrumb>
            <BreadcrumbList className="gap-1.5 sm:gap-2">
                <BreadcrumbItem>
                    <BreadcrumbLink
                        href="/"
                        className="flex items-center gap-1.5 px-2 py-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-foreground/5 transition-all text-xs sm:text-sm font-medium"
                    >
                        <LayoutDashboard className="h-3.5 w-3.5" />
                        <span className="hidden sm:inline">{t("breadcrumbs.home")}</span>
                    </BreadcrumbLink>
                </BreadcrumbItem>

                {pathnames.length > 0 && (
                    <BreadcrumbSeparator className="text-muted-foreground" />
                )}

                {pathnames.map((value, index) => {
                    const to = `/${pathnames.slice(0, index + 1).join("/")}`;
                    const isLast = index === pathnames.length - 1;
                    const label = modLabelMap[value]
                        ? t(modLabelMap[value])
                        : t(`breadcrumbs.${value}`, { defaultValue: value.charAt(0).toUpperCase() + value.slice(1) });

                    return (
                        <div
                            key={to}
                            className="flex items-center gap-1.5 sm:gap-2 animate-in fade-in slide-in-from-left-2 duration-300"
                        >
                            <BreadcrumbItem>
                                {isLast ? (
                                    <BreadcrumbPage className="px-2 py-1 rounded-md text-xs sm:text-sm text-foreground font-semibold bg-foreground/10">
                                        {label}
                                    </BreadcrumbPage>
                                ) : (
                                    <BreadcrumbLink
                                        href={to}
                                        className="px-2 py-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-foreground/5 transition-all text-xs sm:text-sm font-medium"
                                    >
                                        {label}
                                    </BreadcrumbLink>
                                )}
                            </BreadcrumbItem>
                            {!isLast && (
                                <BreadcrumbSeparator className="text-muted-foreground" />
                            )}
                        </div>
                    );
                })}
            </BreadcrumbList>
        </Breadcrumb>
    );
};

// -- Moderator Glass Sidebar ---------------------------------------------------

function ModeratorGlassSidebar({
    collapsed,
    onToggle,
}: {
    collapsed: boolean;
    onToggle: () => void;
}) {
    const { t } = useTranslation();
    const { isRtl } = useLanguage();
    const tooltipSide = isRtl ? "left" : "right";
    const location = useLocation();
    const { user, signOut } = useAuth();
    const { openFeedbackForm } = useFeedbackWidget();

    const isActive = (path: string) =>
        path === "/moderator"
            ? location.pathname === "/moderator"
            : location.pathname.startsWith(path);

    const initials = user?.displayName
        ? user.displayName
              .split(" ")
              .map((n: string) => n[0])
              .join("")
              .toUpperCase()
              .slice(0, 2)
        : "?";

    return (
        <TooltipProvider delayDuration={0}>
            <aside
                className={`
                    h-full overflow-y-auto liquid-glass-heavy flex flex-col border-e border-border
                    relative z-20 transition-[width,background-color] duration-300 ease-in-out
                    ${collapsed ? "w-[68px]" : "w-[260px]"}
                `}
            >
                <div className="flex flex-col flex-1 px-3 py-6">
                    {/* Logo + collapse toggle */}
                    <div
                        className={`flex items-center mb-8 ${
                            collapsed ? "justify-center" : "justify-between px-1"
                        }`}
                    >
                        {!collapsed && (
                            <Link to="/" className="flex items-center gap-3 group">
                                <BrandLogo className="w-8 h-8 glow-blue-soft group-hover:scale-105 transition-transform" />
                                <div className="flex items-center gap-2">
                                    <span className="font-display text-[14px] font-bold text-foreground tracking-[0.15em] uppercase">
                                        {brand.name}
                                    </span>
                                    <Badge
                                        variant="outline"
                                        className="text-xs px-1.5 py-0 border-amber-500/30 text-amber-400 font-semibold uppercase tracking-wider"
                                    >
                                        {t("adminNav.modBadge")}
                                    </Badge>
                                </div>
                            </Link>
                        )}

                        {collapsed && (
                            <Link
                                to="/"
                                className="relative hover:scale-105 transition-transform"
                            >
                                <BrandLogo className="w-8 h-8 glow-blue-soft" />
                                <div className="absolute -bottom-0.5 -end-0.5 w-2.5 h-2.5 rounded-full bg-amber-500 border border-[hsl(225,30%,5%)]" />
                            </Link>
                        )}

                        {!collapsed && (
                            <button
                                onClick={onToggle}
                                className="w-11 h-11 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground/70 hover:bg-foreground/5 transition-colors -me-2"
                                aria-label={t("shell.closeSidebar")}
                            >
                                <PanelLeftClose className="h-5 w-5" />
                            </button>
                        )}
                    </div>

                    {collapsed && (
                        <button
                            onClick={onToggle}
                            className="w-11 h-11 mx-auto rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground/60 hover:bg-foreground/5 transition-all mb-4"
                            aria-label={t("shell.openSidebar")}
                        >
                            <PanelLeftOpen className="h-5 w-5" />
                        </button>
                    )}

                    {/* Back to App link */}
                    {(() => {
                        const backLink = (
                            <Link
                                to="/"
                                className={`
                                    flex items-center rounded-xl text-[14px] transition-all group relative mb-4
                                    ${collapsed ? "justify-center w-10 h-10 mx-auto" : "gap-4 px-3 py-2.5"}
                                    text-muted-foreground hover:text-foreground/75 hover:bg-foreground/5
                                `}
                            >
                                <ArrowLeft className="h-[18px] w-[18px] shrink-0" />
                                {!collapsed && (
                                    <span className="font-medium">{t("adminNav.backToApp")}</span>
                                )}
                            </Link>
                        );
                        if (collapsed) {
                            return (
                                <Tooltip>
                                    <TooltipTrigger asChild>{backLink}</TooltipTrigger>
                                    <TooltipContent side={tooltipSide} className="text-xs">
                                        {t("adminNav.backToApp")}
                                    </TooltipContent>
                                </Tooltip>
                            );
                        }
                        return backLink;
                    })()}

                    {/* Navigation */}
                    <nav className="flex-1 space-y-0.5">
                        {modNavItems.map((item, index) => {
                            const active = isActive(item.href);
                            const Icon = item.icon;
                            // Section label above the first item of each section (expanded only).
                            const sectionHeader = !collapsed && (index === 0 || modNavItems[index - 1].section !== item.section) ? (
                                <div className={`px-3 mb-2 ${index === 0 ? "" : "mt-5"}`}>
                                    <span className="text-xs font-display font-semibold text-muted-foreground uppercase tracking-[0.1em]">
                                        {t(item.section)}
                                    </span>
                                </div>
                            ) : null;

                            const linkContent = (
                                <Link
                                    key={item.href}
                                    to={item.href}
                                    className={`
                                        flex items-center rounded-xl text-[14px] transition-all group relative
                                        ${collapsed ? "justify-center w-10 h-10 mx-auto" : "gap-4 px-3 py-2.5"}
                                        ${
                                            active
                                                ? "text-amber-300 bg-amber-500/[0.08] border border-amber-500/[0.12]"
                                                : "text-muted-foreground hover:text-foreground/75 hover:bg-foreground/5"
                                        }
                                    `}
                                >
                                    {active && (
                                        <div className="absolute inset-0 rounded-xl bg-amber-500/10 pointer-events-none" />
                                    )}
                                    <Icon
                                        className={`h-[18px] w-[18px] shrink-0 ${
                                            active ? "text-amber-300" : ""
                                        }`}
                                    />
                                    {!collapsed && (
                                        <span
                                            className={`font-medium ${
                                                active ? "font-semibold" : ""
                                            }`}
                                        >
                                            {t(item.labelKey)}
                                        </span>
                                    )}
                                </Link>
                            );

                            if (collapsed) {
                                return (
                                    <Tooltip key={item.href}>
                                        <TooltipTrigger asChild>
                                            {linkContent}
                                        </TooltipTrigger>
                                        <TooltipContent side={tooltipSide} className="text-xs">
                                            {t(item.labelKey)}
                                        </TooltipContent>
                                    </Tooltip>
                                );
                            }
                            return sectionHeader ? (
                                <Fragment key={item.href}>
                                    {sectionHeader}
                                    {linkContent}
                                </Fragment>
                            ) : linkContent;
                        })}
                    </nav>

                    {/* Bottom section — user profile */}
                    <div className="mt-auto pt-5 space-y-3">
                        <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                                <button
                                    className={`
                                        flex items-center hover:bg-foreground/5 rounded-xl transition-colors outline-none w-full
                                        ${collapsed ? "justify-center p-1" : "gap-3 px-2 py-2"}
                                    `}
                                >
                                    <div className="w-8 h-8 rounded-lg gradient-bg flex items-center justify-center text-white text-[12px] font-display font-semibold shrink-0">
                                        {initials}
                                    </div>
                                    {!collapsed && (
                                        <div className="flex-1 min-w-0 text-start">
                                            <p className="text-[13px] font-medium text-foreground truncate">
                                                {user?.displayName ?? t("nav.moderator")}
                                            </p>
                                            <p className="text-xs text-muted-foreground truncate">
                                                {user?.email ?? ""}
                                            </p>
                                        </div>
                                    )}
                                </button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent
                                className="w-56 mb-2"
                                align={collapsed ? "center" : "start"}
                                side={tooltipSide}
                            >
                                <DropdownMenuLabel>
                                    <p className="font-medium">
                                        {user?.displayName ?? t("nav.moderator")}
                                    </p>
                                    <p className="text-xs text-muted-foreground font-normal">
                                        {user?.email}
                                    </p>
                                </DropdownMenuLabel>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem asChild>
                                    <Link
                                        to="/settings"
                                        className="cursor-pointer w-full"
                                    >
                                        <Settings className="me-2 h-4 w-4" />
                                        <span>{t("shell.menu.settings")}</span>
                                    </Link>
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                    className="cursor-pointer"
                                    onSelect={() => openFeedbackForm()}
                                >
                                    <MessageSquare className="me-2 h-4 w-4" />
                                    <span>{t("shell.menu.feedback")}</span>
                                </DropdownMenuItem>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem
                                    className="text-red-500 focus:text-red-500 cursor-pointer"
                                    onClick={signOut}
                                >
                                    {t("shell.menu.signOut")}
                                </DropdownMenuItem>
                            </DropdownMenuContent>
                        </DropdownMenu>
                    </div>
                </div>
            </aside>
        </TooltipProvider>
    );
}

// -- Moderator Shell -----------------------------------------------------------

export default function ModeratorShell() {
    const { t } = useTranslation();
    const [collapsed, setCollapsed] = useState<boolean>(() => {
        return localStorage.getItem("moderator_sidebar_collapsed") === "true";
    });

    const handleToggle = () => {
        setCollapsed((prev) => {
            const next = !prev;
            localStorage.setItem("moderator_sidebar_collapsed", String(next));
            return next;
        });
    };

    // Keyboard shortcut: Cmd+B / Ctrl+B toggles sidebar
    useEffect(() => {
        const handleKey = (e: KeyboardEvent) => {
            if (e.key === "b" && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                handleToggle();
            }
        };
        document.addEventListener("keydown", handleKey);
        return () => document.removeEventListener("keydown", handleKey);
    }, []);

    return (
        <div className="flex h-screen overflow-hidden relative">
            <a
                href="#moderator-main-content"
                className="sr-only focus:not-sr-only focus:absolute focus:top-4 focus:start-4 focus:z-[100] focus:px-4 focus:py-2 focus:bg-blue-600 focus:text-white focus:rounded-lg focus:font-semibold focus:outline-none focus:ring-2 focus:ring-white"
            >
                {t("shell.skipToContent")}
            </a>

            {/* Sidebar — hidden on mobile */}
            <div className="hidden lg:block relative z-20">
                <ModeratorGlassSidebar
                    collapsed={collapsed}
                    onToggle={handleToggle}
                />
            </div>

            {/* Main area */}
            <div className="flex-1 flex flex-col min-h-0 overflow-hidden w-full relative z-10">
                {/* Glass header */}
                <header className="sticky top-0 z-10 flex h-14 shrink-0 items-center gap-3 px-4 lg:px-8 liquid-glass border-b border-border border-t-0 border-x-0">
                    <div className="lg:hidden">
                        <Sheet>
                            <SheetTrigger asChild>
                                <button
                                    className="w-11 h-11 flex items-center justify-center rounded-lg text-muted-foreground hover:bg-foreground/5 hover:text-foreground transition-all -ms-2"
                                    aria-label={t("adminNav.openModMenu")}
                                >
                                    <Menu className="h-5 w-5" />
                                </button>
                            </SheetTrigger>
                            <SheetContent
                                side="left"
                                className="w-[260px] p-0 border-e border-border liquid-glass-heavy text-foreground"
                            >
                                <SheetTitle className="sr-only">
                                    {t("adminNav.modNavigation")}
                                </SheetTitle>
                                <ModeratorGlassSidebar
                                    collapsed={false}
                                    onToggle={() => {}}
                                />
                            </SheetContent>
                        </Sheet>
                    </div>

                    <ModeratorBreadcrumbs />

                    <div className="ms-auto flex items-center gap-2">
                        <button
                            className="flex flex-1 items-center gap-2 px-3 py-1.5 rounded-lg text-muted-foreground hover:text-foreground/70 hover:bg-foreground/5 transition-all text-[13px] min-h-[44px] sm:min-h-0"
                            onClick={() =>
                                document.dispatchEvent(
                                    new KeyboardEvent("keydown", {
                                        key: "k",
                                        metaKey: true,
                                    }),
                                )
                            }
                            aria-label={t("shell.search")}
                        >
                            <Search
                                className="h-4 w-4 sm:h-3.5 sm:w-3.5"
                                aria-hidden="true"
                            />
                            <span className="hidden sm:inline">{t("shell.search")}</span>
                            <kbd className="hidden sm:inline-flex h-5 items-center rounded border border-border/50 bg-foreground/5 px-1.5 font-mono text-xs text-muted-foreground">
                                {isMac ? "⌘K" : "Ctrl+K"}
                            </kbd>
                        </button>
                        <NotificationsMenu />
                    </div>
                </header>

                {/* Page content */}
                <main
                    id="moderator-main-content"
                    className="flex-1 overflow-auto"
                    tabIndex={-1}
                >
                    <div className="max-w-[1400px] mx-auto py-6 px-4 lg:py-8 lg:px-8">
                        <Outlet />
                    </div>
                </main>
            </div>

            <CommandPalette />
        </div>
    );
}
