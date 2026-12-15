import type { FileRequest } from "@/types/domain";

/**
 * True when a moderation-queue request matches the admin's search text.
 *
 * Matches title, uploader, material type, and the course and lecturer names in
 * every language, so an admin can find a request whatever language the UI or
 * the query is in. Case-insensitive, ignores surrounding whitespace; an empty
 * query matches everything.
 */
export function matchesQueueSearch(request: FileRequest, query: string): boolean {
    const needle = query.trim().toLowerCase();
    if (!needle) return true;

    const haystack = [
        request.title,
        request.uploaderName,
        request.type,
        request.courseName,
        request.courseNameHe,
        request.courseNameAr,
        request.lecturerName,
        request.lecturerNameHe,
        request.lecturerNameAr,
    ];
    return haystack.some((field) => typeof field === "string" && field.toLowerCase().includes(needle));
}
