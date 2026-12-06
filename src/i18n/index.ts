/**
 * i18n setup — English, Hebrew, Arabic.
 *
 * Language resolution order: localStorage ("language") → browser language →
 * English. Once the user is signed in, `useSyncLanguageFromSettings` adopts the
 * server value (`user_settings.language`), which wins from then on.
 *
 * Every language change updates <html lang/dir> and localStorage, so the
 * document direction can never drift from the active language.
 */
import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import en from "./locales/en.json";
import he from "./locales/he.json";
import ar from "./locales/ar.json";

export const LANGUAGES = [
    { code: "en", name: "English", dir: "ltr" },
    { code: "he", name: "עברית", dir: "rtl" },
    { code: "ar", name: "العربية", dir: "rtl" },
] as const;

export type LanguageCode = (typeof LANGUAGES)[number]["code"];

const STORAGE_KEY = "language";

export function isSupportedLanguage(code: unknown): code is LanguageCode {
    return typeof code === "string" && LANGUAGES.some((l) => l.code === code);
}

export function languageDir(code: string): "ltr" | "rtl" {
    return LANGUAGES.find((l) => l.code === code)?.dir ?? "ltr";
}

function detectInitialLanguage(): LanguageCode {
    try {
        const stored = localStorage.getItem(STORAGE_KEY);
        if (isSupportedLanguage(stored)) return stored;
    } catch { /* storage unavailable */ }
    if (typeof navigator !== "undefined") {
        const browser = navigator.language?.slice(0, 2);
        if (isSupportedLanguage(browser)) return browser;
    }
    return "en";
}

function applyDocumentLanguage(code: string) {
    if (typeof document === "undefined") return;
    document.documentElement.lang = code;
    document.documentElement.dir = languageDir(code);
}

i18n.on("languageChanged", (code) => {
    applyDocumentLanguage(code);
    try { localStorage.setItem(STORAGE_KEY, code); } catch { /* ignore */ }
});

void i18n.use(initReactI18next).init({
    resources: {
        en: { translation: en },
        he: { translation: he },
        ar: { translation: ar },
    },
    lng: detectInitialLanguage(),
    fallbackLng: "en",
    supportedLngs: LANGUAGES.map((l) => l.code),
    interpolation: { escapeValue: false }, // React already escapes
    returnNull: false,
});

applyDocumentLanguage(i18n.language);

export default i18n;
