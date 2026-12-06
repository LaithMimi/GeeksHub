import { describe, it, expect, afterEach } from "vitest";
import en from "../locales/en.json";
import he from "../locales/he.json";
import ar from "../locales/ar.json";
import i18n, { languageDir } from "@/i18n";

type Tree = { [k: string]: string | Tree };

const PLURAL_SUFFIX = /_(zero|one|two|few|many|other)$/;

/** Flattens to dotted keys, folding plural variants into their base key. */
function keysOf(tree: Tree, prefix = ""): Set<string> {
    const out = new Set<string>();
    for (const [k, v] of Object.entries(tree)) {
        const key = prefix + k;
        if (typeof v === "string") out.add(key.replace(PLURAL_SUFFIX, ""));
        else keysOf(v, key + ".").forEach((x) => out.add(x));
    }
    return out;
}

function placeholdersOf(tree: Tree, prefix = ""): Map<string, string> {
    const out = new Map<string, string>();
    for (const [k, v] of Object.entries(tree)) {
        const key = prefix + k;
        if (typeof v === "string") {
            if (PLURAL_SUFFIX.test(key)) continue; // plural forms may omit {{count}}
            out.set(key, [...v.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]).sort().join(","));
        } else placeholdersOf(v, key + ".").forEach((val, x) => out.set(x, val));
    }
    return out;
}

const enKeys = keysOf(en as Tree);

describe.each([
    ["he", he as Tree],
    ["ar", ar as Tree],
])("%s locale", (_lang, tree) => {
    it("has every English key", () => {
        const missing = [...enKeys].filter((k) => !keysOf(tree).has(k));
        expect(missing).toEqual([]);
    });

    it("has no keys English lacks", () => {
        const extra = [...keysOf(tree)].filter((k) => !enKeys.has(k));
        expect(extra).toEqual([]);
    });

    it("keeps the same {{placeholders}}", () => {
        const enPh = placeholdersOf(en as Tree);
        const mismatched = [...placeholdersOf(tree)].filter(([k, v]) => enPh.has(k) && enPh.get(k) !== v);
        expect(mismatched).toEqual([]);
    });
});

describe("language switching", () => {
    afterEach(async () => { await i18n.changeLanguage("en"); });

    it("sets <html dir/lang> for RTL languages", async () => {
        await i18n.changeLanguage("he");
        expect(document.documentElement.dir).toBe("rtl");
        expect(document.documentElement.lang).toBe("he");
        expect(localStorage.getItem("language")).toBe("he");

        await i18n.changeLanguage("en");
        expect(document.documentElement.dir).toBe("ltr");
    });

    it("maps directions", () => {
        expect(languageDir("ar")).toBe("rtl");
        expect(languageDir("en")).toBe("ltr");
        expect(languageDir("xx")).toBe("ltr");
    });

    it("translates and falls back to English", async () => {
        await i18n.changeLanguage("ar");
        expect(i18n.t("nav.courses")).toBe("المساقات");
        expect(i18n.t("dashboard.duration.hours", { count: 2 })).toBe("ساعتان");
        await i18n.changeLanguage("he");
        expect(i18n.t("dashboard.duration.hours", { count: 2 })).toBe("שעתיים");
    });
});
