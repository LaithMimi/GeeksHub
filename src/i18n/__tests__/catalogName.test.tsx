import { renderHook, act } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import i18n from "@/i18n";
import { localizedName, pickLocalized, useLocalizedName } from "../catalogName";

const course = { name: "Data Structures", nameHe: "מבני נתונים", nameAr: "هياكل البيانات" };

describe("catalog names", () => {
    afterEach(async () => { await act(() => i18n.changeLanguage("en")); });

    it("picks the translation for the language", () => {
        expect(localizedName(course, "he")).toBe("מבני נתונים");
        expect(localizedName(course, "ar")).toBe("هياكل البيانات");
        expect(localizedName(course, "en")).toBe("Data Structures");
    });

    it("falls back to English when the translation is missing or blank", () => {
        expect(localizedName({ name: "Physics" }, "he")).toBe("Physics");
        expect(localizedName({ name: "Physics", nameAr: null }, "ar")).toBe("Physics");
        expect(pickLocalized("he", "Physics", "   ")).toBe("Physics");
        expect(localizedName(course, undefined)).toBe("Data Structures");
    });

    it("follows the active UI language and passes undefined through", async () => {
        const { result } = renderHook(() => useLocalizedName());
        expect(result.current.name(course)).toBe("Data Structures");
        expect(result.current.name(undefined)).toBeUndefined();

        await act(() => i18n.changeLanguage("he"));
        expect(result.current.name(course)).toBe("מבני נתונים");
        expect(result.current.pick("Intro", null, "مقدمة")).toBe("Intro");

        await act(() => i18n.changeLanguage("ar"));
        expect(result.current.pick("Intro", null, "مقدمة")).toBe("مقدمة");
    });
});
