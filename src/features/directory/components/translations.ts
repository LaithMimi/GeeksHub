/** Form helpers for the optional Hebrew and Arabic names (C3). */
export interface Translations {
    nameHe: string;
    nameAr: string;
}

export const EMPTY_TRANSLATIONS: Translations = { nameHe: "", nameAr: "" };

/** Form state from an entity's stored translations (null → ""). */
export const translationsOf = (entity?: { nameHe?: string | null; nameAr?: string | null } | null): Translations => ({
    nameHe: entity?.nameHe ?? "",
    nameAr: entity?.nameAr ?? "",
});

/** Request body fields: trimmed, blank → null (clears the translation). */
export const translationsPayload = (v: Translations) => ({
    nameHe: v.nameHe.trim() || null,
    nameAr: v.nameAr.trim() || null,
});
