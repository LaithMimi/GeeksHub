import { describe, expect, it } from "vitest";
import { matchesQueueSearch } from "../queueSearch";
import type { FileRequest } from "@/types/domain";

const request = {
    id: "req-1",
    userId: "user-1",
    uploaderName: "Dana Levi",
    courseId: "3f2b9c1e-0000-4000-8000-000000000001",
    courseName: "Data Structures",
    courseNameHe: "מבני נתונים",
    courseNameAr: "هياكل البيانات",
    lecturerId: "lect-1",
    lecturerName: "Dr. Cohen",
    lecturerNameHe: "ד\"ר כהן",
    lecturerNameAr: null,
    type: "Exam",
    title: "Midterm 2025 solutions",
} as unknown as FileRequest;

describe("matchesQueueSearch", () => {
    it("matches everything for an empty or blank query", () => {
        expect(matchesQueueSearch(request, "")).toBe(true);
        expect(matchesQueueSearch(request, "   ")).toBe(true);
    });

    it("matches the course name in every language", () => {
        expect(matchesQueueSearch(request, "data struct")).toBe(true);
        expect(matchesQueueSearch(request, "מבני")).toBe(true);
        expect(matchesQueueSearch(request, "هياكل")).toBe(true);
    });

    it("matches lecturer, uploader, type and title, case-insensitively", () => {
        expect(matchesQueueSearch(request, "COHEN")).toBe(true);
        expect(matchesQueueSearch(request, "כהן")).toBe(true);
        expect(matchesQueueSearch(request, "dana")).toBe(true);
        expect(matchesQueueSearch(request, "exam")).toBe(true);
        expect(matchesQueueSearch(request, "  midterm ")).toBe(true);
    });

    it("no longer matches the internal course id", () => {
        expect(matchesQueueSearch(request, "3f2b9c1e")).toBe(false);
    });

    it("tolerates missing optional fields", () => {
        const sparse = { ...request, uploaderName: undefined, courseName: undefined, courseNameHe: null } as FileRequest;
        expect(matchesQueueSearch(sparse, "midterm")).toBe(true);
        expect(matchesQueueSearch(sparse, "nothing-here")).toBe(false);
    });
});
