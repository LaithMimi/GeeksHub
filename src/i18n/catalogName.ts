import { useCallback } from "react";
import { useTranslation } from "react-i18next";

/**
 * A major, course or lecturer: `name` is English (always set); `nameHe` and
 * `nameAr` are optional translations an admin may add (C3).
 */
export interface Translatable {
    name: string;
    nameHe?: string | null;
    nameAr?: string | null;
}

/** The translation for `language`, falling back to English when missing or blank. */
export function pickLocalized(
    language: string | undefined,
    en: string,
    he?: string | null,
    ar?: string | null,
): string {
    const translated = language === "he" ? he : language === "ar" ? ar : null;
    return translated?.trim() ? translated : en;
}

/** `entity`'s name in `language`, English as fallback. */
export function localizedName(entity: Translatable, language: string | undefined): string {
    return pickLocalized(language, entity.name, entity.nameHe, entity.nameAr);
}

/**
 * Names in the active UI language. `name(entity)` for a whole entity (passes
 * undefined through, for "not loaded yet"); `pick(en, he, ar)` for API fields
 * that carry the three names flat (e.g. courseName / courseNameHe / courseNameAr).
 */
export function useLocalizedName() {
    const { i18n } = useTranslation();
    const language = i18n.resolvedLanguage;
    const name = useCallback(
        <T extends Translatable | null | undefined>(entity: T): T extends Translatable ? string : string | undefined =>
            (entity ? localizedName(entity, language) : undefined) as T extends Translatable ? string : string | undefined,
        [language],
    );
    const pick = useCallback(
        (en: string, he?: string | null, ar?: string | null) => pickLocalized(language, en, he, ar),
        [language],
    );
    return { name, pick, language };
}
