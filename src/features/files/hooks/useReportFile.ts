import { useMutation, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/queryKeys";
import { reportFile, type NewReport } from "@/features/files/api/reportService";

/** Reports a file; refreshes the staff report list/count if this user is staff. */
export const useReportFile = (fileId: string) => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (report: NewReport) => reportFile(fileId, report),
        onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.reports.root() }),
    });
};
