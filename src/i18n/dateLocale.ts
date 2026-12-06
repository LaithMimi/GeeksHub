import { format, formatDistanceToNow, type Locale } from "date-fns";
import { enUS, he, ar } from "date-fns/locale";
import { useTranslation } from "react-i18next";

const LOCALES: Record<string, Locale> = { en: enUS, he, ar };

/** date-fns locale matching the active UI language. */
export function useDateLocale(): Locale {
    const { i18n } = useTranslation();
    return LOCALES[i18n.resolvedLanguage ?? "en"] ?? enUS;
}

/**
 * Locale-aware date-fns `format` that never throws: missing or invalid
 * dates render `fallback` (default "—") instead of crashing the page.
 */
export function safeFormat(
    value: Date | string | number | null | undefined,
    pattern: string,
    locale?: Locale,
    fallback = "—",
): string {
    if (value === null || value === undefined || value === "") return fallback;
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return fallback;
    try {
        return format(date, pattern, locale ? { locale } : undefined);
    } catch {
        return fallback;
    }
}

/** Like date-fns `formatDistanceToNow(…, { addSuffix: true })`, but never throws. */
export function safeDistanceToNow(
    value: Date | string | number | null | undefined,
    locale?: Locale,
    fallback = "—",
): string {
    if (value === null || value === undefined || value === "") return fallback;
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return fallback;
    return formatDistanceToNow(date, { addSuffix: true, locale });
}
