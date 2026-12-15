import { useCallback, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import i18n, { isSupportedLanguage, languageDir, LANGUAGES, type LanguageCode } from "@/i18n";
import { getSettings } from "@/features/settings/services/settingsService";
import { applyDisplayPreferences, displayPreferencesRevision } from "@/shared/lib/displayPreferences";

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
    // The account the hook currently serves. A response that arrives after the
    // user signed out or switched accounts belongs to someone else: drop it.
    const activeUser = useRef<string | null | undefined>(userId);
    useEffect(() => {
        activeUser.current = userId;
        if (!userId) {
            // Signing out ends the session: the next sign-in, even to the same
            // account, syncs again (a pending response for it is dropped above).
            syncedFor.current = null;
            return;
        }
        if (syncedFor.current === userId) return;
        syncedFor.current = userId;
        // Anything the user changes while the request is in flight is newer than
        // the response: keep it rather than overwrite it with stale values.
        const languageAtRequest = i18n.language;
        const prefsAtRequest = displayPreferencesRevision();
        getSettings()
            .then((s) => {
                if (activeUser.current !== userId) return;
                if (i18n.language === languageAtRequest && isSupportedLanguage(s.language) && s.language !== i18n.language) {
                    void i18n.changeLanguage(s.language);
                }
                if (displayPreferencesRevision() === prefsAtRequest) {
                    applyDisplayPreferences({ reduceMotion: s.reduceMotion, compactMode: s.compactMode });
                }
            })
            .catch(() => { /* keep local choice */ });
    }, [userId]);
}
