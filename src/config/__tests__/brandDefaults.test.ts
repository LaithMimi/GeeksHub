import { describe, it, expect } from "vitest";
import { BRAND_DEFAULTS, institutionFor, resolveBrand } from "../brandDefaults";

describe("resolveBrand", () => {
    it("uses the GeeksHub defaults with no overrides", () => {
        expect(resolveBrand({})).toEqual(BRAND_DEFAULTS);
    });

    it("treats blank env values as unset", () => {
        expect(resolveBrand({ VITE_BRAND_NAME: "  ", VITE_SITE_URL: "" }).name).toBe("GeeksHub");
    });

    it("applies overrides and normalises domain and site URL", () => {
        const b = resolveBrand({
            VITE_BRAND_NAME: "StudyNest",
            VITE_BRAND_EMAIL_DOMAIN: "@Uni.Example.EDU",
            VITE_SITE_URL: "https://nest.example.edu/",
            VITE_CONTACT_EMAIL: "help@example.edu",
        });
        expect(b.name).toBe("StudyNest");
        expect(b.emailDomain).toBe("uni.example.edu");
        expect(b.siteUrl).toBe("https://nest.example.edu");
        expect(b.contactEmail).toBe("help@example.edu");
    });

    it("does not leak the default he/ar institution into a custom one", () => {
        const b = resolveBrand({ VITE_BRAND_INSTITUTION: "Example University" });
        expect(institutionFor(b, "he")).toBe("Example University");
        expect(institutionFor(b, "ar")).toBe("Example University");
    });

    it("uses per-language institution names when given", () => {
        const b = resolveBrand({ VITE_BRAND_INSTITUTION: "Example U", VITE_BRAND_INSTITUTION_HE: "אוניברסיטה" });
        expect(institutionFor(b, "he")).toBe("אוניברסיטה");
        expect(institutionFor(b, "en-US")).toBe("Example U");
    });
});
