import { api } from "@/lib/apiClient";

export interface EmbeddingFailure {
    id: string;
    title: string;
    attempts: number;
    error: string | null;
    updatedAt: string | null;
}

export interface EmbeddingStatus {
    /** Materials per embedding status, e.g. { done: 120, failed: 2 }. Absent statuses have no key. */
    counts: Record<string, number>;
    /** Up to 20 most recent failures. */
    failed: EmbeddingFailure[];
}

/** @backend GET /api/v1/admin/embeddings/status */
export const getEmbeddingStatus = () => api<EmbeddingStatus>("/admin/embeddings/status");
