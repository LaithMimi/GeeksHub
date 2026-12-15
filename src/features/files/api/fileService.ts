import { api, apiFetch } from "@/lib/apiClient";
import type { BadgeTier, Contributor, File } from "@/types/domain";

export interface FileFilters {
    majorId?: string;
    courseId?: string;
    lecturerId?: string;
    type?: string;
    search?: string;
}

/** Backend max page size for GET /files (page_size has `le=100`). */
const FILES_PAGE_SIZE = 100;

/**
 * Fetches a single page of files.
 * @param filters - Filter by courseId, lecturerId, type, search
 * @param page - 1-based page number
 * @backend GET /api/v1/files?course_id=...&type_id=...&lecturer_id=...&search=...&page=...&page_size=...
 */
export const listFilesPage = async (filters: FileFilters, page: number): Promise<File[]> => {
    const params = new URLSearchParams();
    if (filters.courseId) params.append("course_id", filters.courseId);
    if (filters.lecturerId) params.append("lecturer_id", filters.lecturerId);
    if (filters.type) params.append("type_id", filters.type);
    if (filters.search) params.append("search", filters.search);
    params.append("page", String(page));
    params.append("page_size", String(FILES_PAGE_SIZE));

    return await api<File[]>(`/files?${params.toString()}`);
};

/**
 * Lists files with optional filters. The backend paginates this endpoint
 * (page_size defaults to 50, max 100), so we page through until a short page
 * to avoid silently truncating courses that have more than one page of files.
 * @param filters - Filter by courseId, lecturerId, type, search
 */
export const listFiles = async (filters: FileFilters): Promise<File[]> => {
    const all: File[] = [];
    for (let page = 1; ; page++) {
        const batch = await listFilesPage(filters, page);
        all.push(...batch);
        if (batch.length < FILES_PAGE_SIZE) break;
    }
    return all;
};

/**
 * Fetches a single file by ID.
 * @param fileId - The file ID to fetch
 * @backend GET /api/v1/files/:fileId
 * @returns File object with downloadUrl and contentType for the viewer
 */
export const getFile = async (fileId: string): Promise<File | null> => {
    return await api<File>(`/files/${fileId}`);
};

/**
 * Downloads a file's bytes (PDF or image) for the in-app viewer.
 *
 * Prefers the short-lived signed GCS URL from getFile(), so the bytes come
 * straight from Cloud Storage instead of through the API server. Falls back to
 * the API's streaming endpoint when there is no signed URL, it has expired
 * (cached metadata), or the bucket's CORS doesn't allow this origin.
 * @backend GET <signed GCS URL>, fallback GET /api/v1/files/:fileId/stream
 */
export const fetchFileBlob = async (fileId: string, signedUrl?: string | null): Promise<Blob> => {
    if (signedUrl) {
        try {
            // No credentials: the signature is the authorization, and GCS CORS
            // responses don't allow credentialed requests.
            const res = await fetch(signedUrl, { credentials: "omit" });
            if (res.ok) return await res.blob();
        } catch {
            // CORS rejection or network error: fall through to the API stream.
        }
    }
    const res = await apiFetch(`/files/${encodeURIComponent(fileId)}/stream`);
    return await res.blob();
};

/**
 * Fetches top contributors ranked by points.
 * @backend GET /api/v1/reputation/leaderboard
 */
interface LeaderboardEntryResponse {
    userId?: string;
    id?: string;
    name: string;
    totalPoints?: number;
    points?: number;
    badge: BadgeTier;
    major?: string;
}

export const listTopContributors = async (): Promise<Contributor[]> => {
    const rawData = await api<LeaderboardEntryResponse[]>("/reputation/leaderboard");
    return rawData.map((item) => ({
        id: item.userId || item.id || "",
        name: item.name,
        avatar: item.name ? item.name.substring(0, 2).toUpperCase() : "?",
        points: item.totalPoints ?? item.points ?? 0,
        badge: item.badge ?? "newcomer",
        major: item.major || "Unknown",
    }));
}

/** A recently-viewed file entry returned by GET /api/v1/me/recent-files. */
export interface RecentFile {
    id: string;
    title: string;
    courseId: string;
    viewedAt: string;
}

/**
 * Fetches the current user's recently viewed files.
 * @backend GET /api/v1/me/recent-files
 */
export const listRecentFiles = async (): Promise<RecentFile[]> => {
    return await api<RecentFile[]>("/me/recent-files");
}

/**
 * Marks a file as recently viewed for the current user.
 * @param file - The file (only its id is used) to mark as viewed
 * @backend POST /api/v1/me/recent-files/:fileId
 */
export const addRecentFile = async (file: { id: string }): Promise<void> => {
    await api(`/me/recent-files/${file.id}`, { method: "POST" });
}

/**
 * Clears all recently viewed files for the current user.
 * @backend DELETE /api/v1/me/recent-files
 */
export const clearRecentFiles = async (): Promise<void> => {
    await api("/me/recent-files", { method: "DELETE" });
}

/**
 * Updates an existing file.
 * @param fileId - The file ID to update
 * @param data - The fields to update
 * @backend PUT /api/v1/files/:fileId
 */
export const updateFile = async (fileId: string, data: Partial<File>): Promise<File> => {
    return await api<File>(`/files/${fileId}`, {
        method: "PUT",
        body: JSON.stringify(data),
    });
};

/**
 * Deletes a file.
 * @param fileId - The file ID to delete
 * @backend DELETE /api/v1/files/:fileId
 */
export const deleteFile = async (fileId: string): Promise<void> => {
    await api(`/files/${fileId}`, { method: "DELETE" });
};
