/**
 * Display-time labels for server enum/catalog values.
 *
 * The raw values (reject reasons, semester numbers, material type names) are
 * what the API stores and filters on — never translate those. These helpers
 * only map them to the active UI language when rendering, falling back to the
 * English label (or the raw value) for anything unknown.
 */
import i18n from "@/i18n";

const SAFE_KEY = /^[A-Za-z0-9 _-]+$/; // no "." / ":" that i18next would treat as separators

function lookup(prefix: string, value: string | null | undefined, fallback: string): string {
    if (!value || !SAFE_KEY.test(value)) return fallback;
    return i18n.t(`${prefix}.${value}`, { defaultValue: fallback });
}

/** "Lecture Notes" → "סיכומי הרצאות" (falls back to the server name). */
export function materialTypeLabel(name: string | null | undefined): string {
    return name ? lookup("materialTypes", name, name) : i18n.t("course.list.unknownType");
}

/** 1 → "Semester A" / "סמסטר א׳"; unknown numbers render as "Semester N". */
export function semesterLabel(semester: number | string | null | undefined): string {
    const n = Number(semester);
    if (!Number.isFinite(n) || n <= 0) return i18n.t("common.none");
    return i18n.t(`catalog.semesters.${n}`, { defaultValue: i18n.t("dashboard.semesterN", { n }) });
}

/** 2 → "Year 2" / "שנה ב׳". */
export function yearLabel(year: number | string): string {
    return i18n.t("catalog.yearN", { n: year });
}
