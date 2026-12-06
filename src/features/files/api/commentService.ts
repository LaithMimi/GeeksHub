import { api } from "@/lib/apiClient";

/** Matches the backend's COMMENT_MAX_LENGTH. */
export const COMMENT_MAX_LENGTH = 2000;

export interface CommentAuthor {
    id: string;
    name: string;
}

export interface FileComment {
    id: string;
    parentId: string | null;
    /** null once deleted (the list keeps a deleted comment only while it has replies) */
    body: string | null;
    author: CommentAuthor | null;
    isUploader: boolean;
    /** author is ADMIN or MODERATOR */
    isStaff: boolean;
    createdAt: string;
    editedAt: string | null;
    deleted: boolean;
    canEdit: boolean;
    canDelete: boolean;
    replies: FileComment[];
}

/** @backend GET /api/v1/files/:fileId/comments (top-level, oldest first, replies nested) */
export const listComments = (fileId: string) =>
    api<FileComment[]>(`/files/${fileId}/comments`);

/** @backend POST /api/v1/files/:fileId/comments */
export const createComment = (fileId: string, body: string, parentId?: string) =>
    api<FileComment>(`/files/${fileId}/comments`, {
        method: "POST",
        body: JSON.stringify(parentId ? { body, parent_id: parentId } : { body }),
    });

/** @backend PATCH /api/v1/comments/:id (author only) */
export const updateComment = (id: string, body: string) =>
    api<FileComment>(`/comments/${id}`, { method: "PATCH", body: JSON.stringify({ body }) });

/** @backend DELETE /api/v1/comments/:id (author or staff) */
export const deleteComment = (id: string) =>
    api<void>(`/comments/${id}`, { method: "DELETE" });
