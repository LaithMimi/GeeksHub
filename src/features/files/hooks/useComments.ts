import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/queryKeys";
import { createComment, deleteComment, listComments, updateComment } from "@/features/files/api/commentService";

/** The discussion thread for one file. */
export function useComments(fileId: string) {
    return useQuery({
        queryKey: queryKeys.comments.file(fileId),
        queryFn: () => listComments(fileId),
        enabled: !!fileId,
    });
}

/**
 * Create / edit / delete for one file's thread. Every mutation refetches the
 * thread rather than patching the cache: deletes can hide whole threads and
 * the server decides what is shown.
 */
export function useCommentMutations(fileId: string) {
    const qc = useQueryClient();
    const refresh = () => qc.invalidateQueries({ queryKey: queryKeys.comments.file(fileId) });

    const create = useMutation({
        mutationFn: ({ body, parentId }: { body: string; parentId?: string }) => createComment(fileId, body, parentId),
        onSuccess: refresh,
    });
    const update = useMutation({
        mutationFn: ({ id, body }: { id: string; body: string }) => updateComment(id, body),
        onSuccess: refresh,
    });
    const remove = useMutation({
        mutationFn: (id: string) => deleteComment(id),
        onSuccess: refresh,
    });
    return { create, update, remove };
}
