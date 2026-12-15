/**
 * White-label settings. Each deployment can override any of these with a
 * VITE_BRAND_* / VITE_SITE_URL / VITE_CONTACT_EMAIL build-time env var; the
 * values below are the GeeksHub (Azrieli College) defaults.
 *
 * Plain data with no Vite/browser APIs, so vite.config.ts can import it too
 * (it fills the <head> tags in index.html from the same source).
 */
export interface BrandConfig {
    /** Product name shown to users and in link previews. */
    name: string;
    /** Institution name per UI language ("en" is the fallback). */
    institution: { en: string; he?: string; ar?: string };
    /** Logo mark for light mode (path under public/ or absolute URL). */
    logo: string;
    /** Logo mark for dark mode; defaults to `logo` when only that is overridden. */
    logoDark: string;
    /** Browser tab icon; defaults to `logo` when that is overridden. */
    favicon: string;
    /** Allowed sign-up email domain, without the "@". */
    emailDomain: string;
    /** Public origin, no trailing slash. Used for canonical and og:url. */
    siteUrl: string;
    /** Path or absolute URL of the 1200×630 link-preview image. */
    ogImage: string;
    /** Theme colour for browser chrome. */
    themeColor: string;
    /** Public contact address; empty hides it on the legal pages. */
    contactEmail: string;
}

export const BRAND_DEFAULTS: BrandConfig = {
    name: "GeeksHub",
    institution: {
        en: "Azrieli College (JCE)",
        he: "המכללה האקדמית עזריאלי (JCE)",
        ar: "كلية عزرائيلي الأكاديمية (JCE)",
    },
    logo: "/logo.svg",
    logoDark: "/logo-dark.svg",
    favicon: "/logo.svg",
    emailDomain: "post.jce.ac.il",
    siteUrl: "https://geekshub.questagency.ai",
    ogImage: "/og-image.png",
    themeColor: "#0a0d14",
    contactEmail: "",
};

type Env = Record<string, string | undefined>;

/** Applies VITE_* overrides from `env` on top of the defaults. */
export function resolveBrand(env: Env): BrandConfig {
    const pick = (key: string, fallback: string) => env[key]?.trim() || fallback;
    const d = BRAND_DEFAULTS;
    const logo = pick("VITE_BRAND_LOGO", d.logo);
    // A custom logo without its own dark variant or favicon is used for those
    // too, rather than mixing it with the default marks.
    const customLogo = Boolean(env.VITE_BRAND_LOGO?.trim());
    return {
        name: pick("VITE_BRAND_NAME", d.name),
        institution: {
            en: pick("VITE_BRAND_INSTITUTION", d.institution.en),
            // A custom English institution without its own translation should
            // not fall back to the Azrieli default in he/ar.
            he: env.VITE_BRAND_INSTITUTION_HE?.trim() || (env.VITE_BRAND_INSTITUTION?.trim() ? undefined : d.institution.he),
            ar: env.VITE_BRAND_INSTITUTION_AR?.trim() || (env.VITE_BRAND_INSTITUTION?.trim() ? undefined : d.institution.ar),
        },
        logo,
        logoDark: pick("VITE_BRAND_LOGO_DARK", customLogo ? logo : d.logoDark),
        favicon: pick("VITE_BRAND_FAVICON", customLogo ? logo : d.favicon),
        emailDomain: pick("VITE_BRAND_EMAIL_DOMAIN", d.emailDomain).replace(/^@/, "").toLowerCase(),
        siteUrl: pick("VITE_SITE_URL", d.siteUrl).replace(/\/$/, ""),
        ogImage: pick("VITE_BRAND_OG_IMAGE", d.ogImage),
        themeColor: pick("VITE_BRAND_THEME_COLOR", d.themeColor),
        contactEmail: pick("VITE_CONTACT_EMAIL", d.contactEmail),
    };
}

/** Institution name for a UI language, falling back to English. */
export function institutionFor(brand: BrandConfig, lang: string): string {
    const code = lang.split("-")[0] as keyof BrandConfig["institution"];
    return brand.institution[code] || brand.institution.en;
}
