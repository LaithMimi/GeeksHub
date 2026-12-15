import { useQuery } from "@tanstack/react-query";
import { queryKeys } from "@/lib/queryKeys";
import { getEmbeddingStatus } from "@/features/admin/api/embeddingsService";

/** Failed embedding jobs: files the AI assistant can't search until they're retried. */
export const useFailedEmbeddingCount = () => useQuery({
    queryKey: queryKeys.embeddings.status(),
    queryFn: getEmbeddingStatus,
    select: (d) => d.counts.failed ?? 0,
});
