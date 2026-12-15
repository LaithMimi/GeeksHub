/**
 * ============================================================================
 * SETTINGS PAGE – Enhanced with working theme switching
 * ============================================================================
 *
 * @backend ALL settings except theme should be persisted via:
 *   GET  /api/me/settings   → load on mount
 *   PATCH /api/me/settings  → save on change (debounced)
 * ============================================================================
 */

import { useState, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { useLanguage } from "@/shared/hooks/useLanguage";
import { isSupportedLanguage, type LanguageCode } from "@/i18n";
import { Monitor, Globe, CheckCircle, Sun, Moon, Laptop, Palette, BookOpen, Bell, ShieldCheck } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useTheme } from "@/shared/hooks/useTheme";
import { useMajors, useYears } from "@/features/courses/hooks/useCatalog";
import { getSettings, updateSettings, type SettingsPatch } from "../services/settingsService";
import { PrivacySection } from "../components/PrivacySection";
import { useLocalizedName } from "@/i18n/catalogName";
import { applyDisplayPreferences, getStoredDisplayPreferences } from "@/shared/lib/displayPreferences";

export default function Settings() {
    const { t } = useTranslation();
    const { name: localName } = useLocalizedName();
    const { theme, setTheme } = useTheme();
    const { language, setLanguage: applyLanguage, languages } = useLanguage();
    const { data: majors = [] } = useMajors();
    const { data: years = [] } = useYears();

    const [defaultMajor, setDefaultMajor] = useState("none");
    const [defaultYear, setDefaultYear] = useState("none");
    const [notifications, setNotifications] = useState({ newMaterials: false, adminUpdates: false, comments: false });
    const [reduceMotion, setReduceMotion] = useState(false);
    const [compactMode, setCompactMode] = useState(false);

    // Race guards: `dirtyRef` flips when the user touches a control, `hydrated`
    // when the initial load settles. Hydration must not clobber an edit made
    // while the request was in flight, and no PATCH may fire pre-hydration
    // (it would write default values over the user's stored settings).
    const dirtyRef = useRef(false);
    const [hydrated, setHydrated] = useState(false);

    /** Wraps a state setter so user-driven changes mark the form dirty. */
    function touch<T>(setter: (v: T) => void) {
        return (v: T) => { dirtyRef.current = true; setter(v); };
    }

    // Load from API once on mount; fall back to localStorage if the request fails.
    useEffect(() => {
        getSettings()
            .then(s => {
                if (dirtyRef.current) return; // user already edited — don't clobber
                if (isSupportedLanguage(s.language)) applyLanguage(s.language);
                setDefaultMajor(s.defaultMajorId ?? "none");
                setDefaultYear(s.defaultYearId != null ? String(s.defaultYearId) : "none");
                setNotifications({ newMaterials: s.notifyNewMaterials, adminUpdates: s.notifyAdminUpdates, comments: s.notifyComments });
                setReduceMotion(s.reduceMotion);
                setCompactMode(s.compactMode);
            })
            .catch(() => {
                if (dirtyRef.current) return;
                // Offline / not logged in — keep localStorage defaults
                setDefaultMajor(localStorage.getItem("geekshub-default-major") || "none");
                setDefaultYear(localStorage.getItem("geekshub-default-year") || "none");
                try {
                    const saved = localStorage.getItem("geekshub-notifications");
                    if (saved) setNotifications(JSON.parse(saved));
                } catch { /* ignore */ }
                const stored = getStoredDisplayPreferences();
                setReduceMotion(stored.reduceMotion);
                setCompactMode(stored.compactMode);
            })
            .finally(() => setHydrated(true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Debounced API sync — fires 600 ms after the last change. Only saves once
    // hydrated (so a pre-load PATCH can't overwrite stored settings) and only
    // when the user actually changed something (hydration itself never echoes
    // the loaded values back to the server).
    const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    useEffect(() => {
        if (!hydrated || !dirtyRef.current) return;

        const patch: SettingsPatch = {
            language,
            defaultMajorId: defaultMajor === "none" ? null : defaultMajor,
            defaultYearId: defaultYear === "none" ? null : Number(defaultYear),
            notifyNewMaterials: notifications.newMaterials,
            notifyAdminUpdates: notifications.adminUpdates,
            notifyComments: notifications.comments,
            reduceMotion,
            compactMode,
        };

        if (debounceRef.current) clearTimeout(debounceRef.current);
        debounceRef.current = setTimeout(() => {
            // A fixed toast id collapses repeated failures (e.g. offline while
            // flipping several toggles) into one message.
            updateSettings(patch).catch(() => {
                toast.error(t("settings.saveFailed"), { id: "settings-save-failed" });
            });
        }, 600);

        return () => { if (debounceRef.current) clearTimeout(debounceRef.current); };
    }, [hydrated, language, defaultMajor, defaultYear, notifications, reduceMotion, compactMode, t]);

    // Apply (and cache) the toggles once the stored values are loaded, so the
    // pre-hydration defaults never switch off a preference the user has on.
    useEffect(() => {
        if (!hydrated) return;
        applyDisplayPreferences({ reduceMotion, compactMode });
    }, [hydrated, reduceMotion, compactMode]);

    useEffect(() => {
        if (notifications.adminUpdates && "Notification" in window && Notification.permission === "default") {
            Notification.requestPermission();
        }
    }, [notifications.adminUpdates]);

    const themeOptions = [
        {
            value: "light" as const,
            label: t("settings.theme.light"),
            icon: Sun,
            preview: (
                <div className="w-full h-20 rounded-lg bg-gradient-to-br from-[#f8f6ff] to-[#ebe5ff] relative overflow-hidden border border-black/[0.06]">
                    <div className="absolute top-2 start-2 end-2 h-3 rounded bg-white/80 border border-black/[0.06]" />
                    <div className="absolute bottom-2 start-2 w-8 h-8 rounded-lg bg-white border border-black/[0.06]" />
                    <div className="absolute bottom-2 start-12 end-2 space-y-1">
                        <div className="h-2 rounded bg-black/[0.08] w-3/4" />
                        <div className="h-2 rounded bg-black/[0.05] w-1/2" />
                    </div>
                </div>
            ),
        },
        {
            value: "dark" as const,
            label: t("settings.theme.dark"),
            icon: Moon,
            preview: (
                <div className="w-full h-20 rounded-lg bg-gradient-to-br from-[#0c0014] to-[#0d0030] relative overflow-hidden border border-border">
                    <div className="absolute top-2 start-2 end-2 h-3 rounded bg-foreground/10 border border-border" />
                    <div className="absolute bottom-2 start-2 w-8 h-8 rounded-lg bg-foreground/10 border border-border" />
                    <div className="absolute bottom-2 start-12 end-2 space-y-1">
                        <div className="h-2 rounded bg-foreground/10 w-3/4" />
                        <div className="h-2 rounded bg-foreground/5 w-1/2" />
                    </div>
                </div>
            ),
        },
        {
            value: "system" as const,
            label: t("settings.theme.system"),
            icon: Laptop,
            preview: (
                <div className="w-full h-20 rounded-lg relative overflow-hidden border border-border">
                    <div className="absolute inset-0 w-1/2 bg-gradient-to-br from-[#f8f6ff] to-[#ebe5ff]" />
                    <div className="absolute inset-0 left-1/2 bg-gradient-to-br from-[#0c0014] to-[#0d0030]" />
                    <div className="absolute top-2 start-2 end-2 h-3 rounded bg-white/40 border border-black/[0.04]" />
                    <div className="absolute bottom-2 start-2 end-2 space-y-1">
                        <div className="h-2 rounded bg-black/[0.08] w-3/4" />
                        <div className="h-2 rounded bg-black/[0.04] w-1/2" />
                    </div>
                </div>
            ),
        },
    ];

    return (
        <div className="animate-fade-in max-w-3xl mx-auto pb-20">
            {/* Header */}
            <div className="top-0 z-20 py-4 mb-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                <div>
                    <h1 className="text-[28px] font-display font-bold text-foreground tracking-[-0.03em]">{t("settings.title")}</h1>
                    <p className="text-[13px] text-muted-foreground mt-0.5">{t("settings.subtitle")}</p>
                </div>
            </div>

            <div className="space-y-6">
                {/* 1. Theme / Appearance — Featured Section */}
                <GlassSection icon={Palette} iconColor="text-violet-400" title={t("settings.theme.title")} desc={t("settings.theme.desc")}>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        {themeOptions.map(option => {
                            const Icon = option.icon;
                            const isActive = theme === option.value;
                            return (
                                <button
                                    key={option.value}
                                    onClick={() => setTheme(option.value)}
                                    aria-label={t("settings.theme.select", { theme: option.label })}
                                    className={`relative rounded-xl p-3 text-start transition-all duration-200 border-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 ${isActive
                                        ? "border-blue-500 bg-blue-500/[0.08] shadow-[0_0_20px_rgba(37,99,235,0.15)]"
                                        : "border-transparent liquid-glass-subtle hover:border-border/50 dark:hover:border-border/50 hover:border-black/[0.12]"
                                        }`}
                                >
                                    {/* Preview */}
                                    {option.preview}

                                    {/* Label */}
                                    <div className="flex items-center gap-2 mt-3">
                                        <Icon className={`h-4 w-4 ${isActive ? "text-blue-500" : "text-muted-foreground"}`} />
                                        <span className={`text-[13px] font-display font-semibold ${isActive ? "text-foreground" : "text-muted-foreground"}`}>
                                            {option.label}
                                        </span>
                                    </div>

                                    {/* Active indicator */}
                                    {isActive && (
                                        <div className="absolute top-2 end-2 h-5 w-5 rounded-full gradient-bg flex items-center justify-center">
                                            <CheckCircle className="h-3 w-3 text-foreground" />
                                        </div>
                                    )}
                                </button>
                            );
                        })}
                    </div>
                </GlassSection>

                {/* 2. Display */}
                <GlassSection icon={Monitor} iconColor="text-blue-400" title={t("settings.display.title")} desc={t("settings.display.desc")}>
                    {/* Language */}
                    <div className="space-y-3 pb-4 border-b border-border">
                        <div>
                            <span className="text-[14px] font-medium text-foreground">{t("settings.language.label")}</span>
                            <p className="text-[12px] text-muted-foreground mt-0.5">{t("settings.language.desc")}</p>
                        </div>
                        <div className="flex items-center gap-3">
                            <Globe className="h-4 w-4 text-muted-foreground" />
                            <Select value={language} onValueChange={touch((v: string) => { if (isSupportedLanguage(v)) applyLanguage(v as LanguageCode); })}>
                                <SelectTrigger aria-label={t("settings.language.aria")} className="w-[180px] liquid-glass-subtle text-foreground h-10 [&>span]:text-[13px]">
                                    <SelectValue placeholder={t("settings.language.placeholder")} />
                                </SelectTrigger>
                                <SelectContent className="liquid-glass border-border/50">
                                    {languages.map(lang => (
                                        <SelectItem key={lang.code} value={lang.code} className="text-foreground focus:bg-foreground/10 focus:text-foreground">
                                            <div className="flex items-center justify-between w-full gap-4">
                                                <span>{lang.name}</span>
                                                {lang.dir === 'rtl' && (
                                                    <span className="text-xs px-1.5 py-0.5 rounded border border-border/50 text-muted-foreground">RTL</span>
                                                )}
                                            </div>
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                    </div>

                    <GlassToggle
                        id="compact-mode"
                        label={t("settings.display.compact")}
                        desc={t("settings.display.compactDesc")}
                        checked={compactMode}
                        onCheckedChange={touch(setCompactMode)}
                    />
                    <GlassToggle
                        id="reduce-motion"
                        label={t("settings.display.reduceMotion")}
                        desc={t("settings.display.reduceMotionDesc")}
                        checked={reduceMotion}
                        onCheckedChange={touch(setReduceMotion)}
                    />
                </GlassSection>



                {/* 3. Study Defaults */}
                <GlassSection icon={BookOpen} iconColor="text-blue-400" title={t("settings.defaults.title")} desc={t("settings.defaults.desc")}>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <GlassSelect 
                            label={t("settings.defaults.major")}
                            value={defaultMajor}
                            onValueChange={touch(setDefaultMajor)}
                            displayValue={localName(majors.find(m => m.id === defaultMajor)) || (defaultMajor === "none" ? t("common.none") : t("common.loading"))}
                        >
                            <SelectItem value="none">{t("common.none")}</SelectItem>
                            {majors.map(m => <SelectItem key={m.id} value={m.id}>{localName(m)}</SelectItem>)}
                        </GlassSelect>
                        <GlassSelect 
                            label={t("settings.defaults.year")}
                            value={defaultYear}
                            onValueChange={touch(setDefaultYear)}
                            displayValue={years.find(y => y.id.toString() === defaultYear)?.label || (defaultYear === "none" ? t("common.none") : t("common.loading"))}
                        >
                            <SelectItem value="none">{t("common.none")}</SelectItem>
                            {years.map(y => <SelectItem key={y.id} value={y.id.toString()}>{y.label}</SelectItem>)}
                        </GlassSelect>
                    </div>
                </GlassSection>

                {/* 4. Notifications */}
                <GlassSection icon={Bell} iconColor="text-amber-400" title={t("settings.notifications.title")} desc={t("settings.notifications.desc")}>
                    <GlassToggle
                        id="notify-new-materials"
                        label={t("settings.notifications.newMaterials")}
                        desc={t("settings.notifications.newMaterialsDesc")}
                        checked={notifications.newMaterials}
                        onCheckedChange={touch((v: boolean) => setNotifications(prev => ({ ...prev, newMaterials: v })))}
                    />
                    <GlassToggle
                        id="notify-request-updates"
                        label={t("settings.notifications.requestUpdates")}
                        desc={t("settings.notifications.requestUpdatesDesc")}
                        checked={notifications.adminUpdates}
                        onCheckedChange={touch((v: boolean) => setNotifications(prev => ({ ...prev, adminUpdates: v })))}
                    />
                    <GlassToggle
                        id="notify-comments"
                        label={t("settings.notifications.comments")}
                        desc={t("settings.notifications.commentsDesc")}
                        checked={notifications.comments}
                        onCheckedChange={touch((v: boolean) => setNotifications(prev => ({ ...prev, comments: v })))}
                    />
                </GlassSection>

                {/* 5. Privacy */}
                <GlassSection icon={ShieldCheck} iconColor="text-emerald-400" title={t("settings.privacy.title")} desc={t("settings.privacy.desc")}>
                    <PrivacySection />
                </GlassSection>
            </div>
        </div>
    );
}

// --- Reusable Glass Subcomponents ---

function GlassSection({ icon: Icon, iconColor, title, desc, children }: {
    icon: React.ElementType;
    iconColor: string;
    title: string;
    desc: string;
    children: React.ReactNode;
}) {
    return (
        <section className="liquid-glass rounded-2xl overflow-hidden">
            <div className="px-6 py-5 border-b border-border dark:border-border border-black/[0.06]">
                <div className="flex items-center gap-2.5 mb-1">
                    <Icon className={`h-[18px] w-[18px] ${iconColor}`} />
                    <h2 className="text-[16px] font-display font-bold text-foreground">{title}</h2>
                </div>
                <p className="text-[12px] text-muted-foreground ms-[30px]">{desc}</p>
            </div>
            <div className="px-6 py-5 space-y-4">
                {children}
            </div>
        </section>
    );
}

function GlassToggle({ id, label, desc, checked, onCheckedChange, disabled }: {
    id: string;
    label: string;
    desc: string;
    checked: boolean;
    onCheckedChange: (v: boolean) => void;
    disabled?: boolean;
}) {
    return (
        <div className="flex flex-row items-center justify-between min-h-[44px] py-1.5 gap-3">
            <div className="space-y-0.5 flex-1 min-w-0 pe-2">
                <div className="flex items-center gap-2">
                    <label htmlFor={id} className={`text-[14px] font-medium cursor-pointer select-none block truncate ${disabled ? 'text-muted-foreground' : 'text-foreground'}`}>{label}</label>
                </div>
                <p className={`text-[12px] leading-snug break-words ${disabled ? 'text-muted-foreground' : 'text-muted-foreground'}`}>{desc}</p>
            </div>
            <div className="shrink-0 flex items-center">
                <Switch id={id} aria-label={label} checked={checked} onCheckedChange={onCheckedChange} disabled={disabled} />
            </div>
        </div>
    );
}

function GlassSelect({ label, value, onValueChange, children, disabled, displayValue }: {
    label: string;
    value: string;
    onValueChange: (v: string) => void;
    children: React.ReactNode;
    disabled?: boolean;
    displayValue?: string;
}) {
    const { t } = useTranslation();
    const defaultAriaLabel = t("common.selectX", { label });
    return (
        <div className="space-y-2">
            <div className="flex items-center gap-2">
                <label className={`text-[12px] font-display font-semibold uppercase tracking-wider block ${disabled ? 'text-muted-foreground' : 'text-muted-foreground'}`}>{label}</label>
            </div>
            <Select value={value} onValueChange={onValueChange} disabled={disabled}>
                <SelectTrigger aria-label={defaultAriaLabel} className={`liquid-glass-subtle transition-all [&>span]:text-[13px] h-10 ${disabled ? 'opacity-50 cursor-not-allowed' : 'text-foreground hover:bg-foreground/5 dark:hover:bg-foreground/5 hover:bg-black/[0.02]'}`}>
                    <SelectValue>
                        {displayValue}
                    </SelectValue>
                </SelectTrigger>
                <SelectContent className="liquid-glass border-border/50 dark:border-border/50 border-black/[0.1]">
                    {children}
                </SelectContent>
            </Select>
        </div>
    );
}
