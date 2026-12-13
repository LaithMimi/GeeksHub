import { useTranslation } from "react-i18next";
import { institutionFor, resolveBrand } from "./brandDefaults";

/** This build's brand (defaults + VITE_* overrides). */
export const brand = resolveBrand(import.meta.env as Record<string, string | undefined>);

/**
 * i18n interpolation values for brand-neutral strings:
 * {{brand}}, {{institution}} (in the active language) and {{domain}}.
 */
export function useBrandVars() {
    const { i18n } = useTranslation();
    return {
        brand: brand.name,
        institution: institutionFor(brand, i18n.language),
        domain: brand.emailDomain,
    };
}
