import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { ApiError } from "@/lib/apiClient";
import i18n from "@/i18n";
import { requestMaterials } from "@/features/files/api/materialRequestService";

/**
 * Requests that the cohort upload materials for a course. Surfaces the outcome
 * (how many were notified, or that it was already requested) via a toast.
 */
export const useRequestMaterials = () =>
    useMutation({
        mutationFn: ({ courseId, typeId }: { courseId: string; typeId?: string }) =>
            requestMaterials(courseId, typeId),
        onSuccess: (res) => {
            if (res.alreadyRequested) {
                toast.info(i18n.t("course.request.already"));
            } else if (res.notified > 0) {
                toast.success(i18n.t("course.request.sent", { count: res.notified }));
            } else {
                toast.success(i18n.t("course.request.noted"));
            }
        },
        onError: (err) =>
            toast.error(err instanceof ApiError ? err.message : i18n.t("course.request.failed")),
    });
