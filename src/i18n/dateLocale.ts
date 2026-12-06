import type { Locale } from "date-fns";
import { enUS, he, ar } from "date-fns/locale";
import { useTranslation } from "react-i18next";

const LOCALES: Record<string, Locale> = { en: enUS, he, ar };

/** date-fns locale matching the active UI language. */
export function useDateLocale(): Locale {
    const { i18n } = useTranslation();
    return LOCALES[i18n.resolvedLanguage ?? "en"] ?? enUS;
}
