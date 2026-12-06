import { describe, it, expect, afterEach } from "vitest";
import { he } from "date-fns/locale";
import i18n from "@/i18n";
import { safeFormat, safeDistanceToNow } from "@/i18n/dateLocale";
import { materialTypeLabel, semesterLabel, yearLabel } from "@/i18n/labels";
import { rejectReasonLabel } from "@/lib/constants";

afterEach(async () => {
    await i18n.changeLanguage("en");
});

describe("safeFormat", () => {
    it("formats valid dates", () => {
        expect(safeFormat("2026-03-05T12:00:00Z", "yyyy-MM-dd")).toBe("2026-03-05");
    });

    it("returns the fallback for missing or invalid dates instead of throwing", () => {
        expect(safeFormat(undefined, "PP")).toBe("—");
        expect(safeFormat(null, "PP")).toBe("—");
        expect(safeFormat("", "PP")).toBe("—");
        expect(safeFormat("not a date", "PP", undefined, "n/a")).toBe("n/a");
    });

    it("uses the given date-fns locale", () => {
        expect(safeFormat(new Date(2026, 0, 15), "MMMM", he)).toBe("ינואר");
    });
});

describe("safeDistanceToNow", () => {
    it("returns the fallback for invalid input", () => {
        expect(safeDistanceToNow("garbage")).toBe("—");
        expect(safeDistanceToNow(undefined)).toBe("—");
    });

    it("renders a relative time with suffix", () => {
        expect(safeDistanceToNow(Date.now() - 5 * 60_000)).toMatch(/ago$/);
    });
});

describe("display labels", () => {
    it("translates known material types and passes unknown ones through", async () => {
        expect(materialTypeLabel("Lecture Notes")).toBe("Lecture Notes");
        expect(materialTypeLabel("Lab Report")).toBe("Lab Report");
        expect(materialTypeLabel(undefined)).toBe("Unknown type");
        expect(materialTypeLabel("a.b")).toBe("a.b"); // never treated as a nested key
        await i18n.changeLanguage("he");
        expect(materialTypeLabel("Lecture Notes")).toBe("סיכומי הרצאות");
        expect(materialTypeLabel("Lab Report")).toBe("Lab Report");
    });

    it("labels semesters and years, with a fallback for unknown semesters", async () => {
        expect(semesterLabel(1)).toBe("Semester A");
        expect(semesterLabel("3")).toBe("Summer");
        expect(semesterLabel(7)).toMatch(/7/);
        expect(semesterLabel(undefined)).not.toMatch(/undefined|NaN/);
        expect(yearLabel(2)).toBe("Year 2");
        await i18n.changeLanguage("ar");
        expect(semesterLabel(2)).toBe("الفصل الثاني");
    });

    it("translates reject-reason enums but leaves free text alone", async () => {
        expect(rejectReasonLabel("DUPLICATE")).toBe("Duplicate content");
        expect(rejectReasonLabel("blurry scan")).toBe("blurry scan");
        await i18n.changeLanguage("he");
        expect(rejectReasonLabel("OUTDATED")).toBe("חומר מיושן");
    });
});
