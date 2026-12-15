import { useCallback, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import i18n, { isSupportedLanguage, languageDir, LANGUAGES, type LanguageCode } from "@/i18n";
import { getSettings } from "@/features/settings/services/settingsService";
import { applyDisplayPreferences } from "@/shared/lib/displayPreferences";

/** Active language, its direction, and a setter. */
export function useLanguage() {
    const { i18n: inst } = useTranslation();
    const language = (isSupportedLanguage(inst.resolvedLanguage) ? inst.resolvedLanguage : "en") as LanguageCode;
    const setLanguage = useCallback((code: LanguageCode) => { void i18n.changeLanguage(code); }, []);
    return {
        language,
        dir: languageDir(language),
        isRtl: languageDir(language) === "rtl",
        setLanguage,
        languages: LANGUAGES,
    };
}

/**
 * Once per signed-in session, adopt the language and display preferences stored
 * on the server (`user_settings`) so the choices follow the user across devices.
 */
export function useSyncLanguageFromSettings(userId: string | null | undefined) {
    const syncedFor = useRef<string | null>(null);
    useEffect(() => {
        if (!userId || syncedFor.current === userId) return;
        syncedFor.current = userId;
        getSettings()
            .then((s) => {
                if (isSupportedLanguage(s.language) && s.language !== i18n.language) {
                    void i18n.changeLanguage(s.language);
                }
                applyDisplayPreferences({ reduceMotion: s.reduceMotion, compactMode: s.compactMode });
            })
            .catch(() => { /* keep local choice */ });
    }, [userId]);
}
