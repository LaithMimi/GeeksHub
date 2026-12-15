import { resolveBrand } from "./brandDefaults";

/**
 * This build's brand (defaults + VITE_* overrides).
 *
 * Translations use {{brand}}, {{institution}} and {{domain}}; i18next fills
 * them in every t() call through defaultVariables (see src/i18n/index.ts).
 */
export const brand = resolveBrand(import.meta.env as Record<string, string | undefined>);
