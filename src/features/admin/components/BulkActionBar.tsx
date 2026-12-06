/**
 * BulkActionBar Component
 * 
 * A sticky bar that appears when rows are selected in the DataTable.
 * Provides bulk approve/reject actions with confirmation.
 */

import { CheckCircle2, XCircle, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useTranslation } from "react-i18next";

interface BulkActionBarProps {
    selectedCount: number;
    onApprove: () => void;
    onReject: () => void;
    onClear: () => void;
    isApproving?: boolean;
    isRejecting?: boolean;
    isCoolingDown?: boolean;
    cooldownSeconds?: number;
}

export function BulkActionBar({
    selectedCount,
    onApprove,
    onReject,
    onClear,
    isApproving = false,
    isRejecting = false,
    isCoolingDown = false,
    cooldownSeconds = 0,
}: BulkActionBarProps) {
    const { t } = useTranslation();
    if (selectedCount === 0) return null;

    return (
        <div className="sticky bottom-4 z-50 mx-auto max-w-2xl animate-in slide-in-from-bottom-4 duration-300">
            <div className="flex items-center gap-3 rounded-lg border bg-background/95 backdrop-blur p-3 shadow-lg">
                <Badge variant="secondary" className="text-sm">
                    {t("bulk.selected", { count: selectedCount })}
                </Badge>

                <div className="flex-1" />

                <Button
                    variant="default"
                    size="sm"
                    className="gap-1.5 bg-green-600 hover:bg-green-700"
                    onClick={onApprove}
                    disabled={isApproving || isRejecting || isCoolingDown}
                >
                    <CheckCircle2 className="h-4 w-4" />
                    {isCoolingDown ? t("bulk.wait", { seconds: cooldownSeconds }) : t("bulk.approveAll")}
                </Button>

                <Button
                    variant="destructive"
                    size="sm"
                    className="gap-1.5"
                    onClick={onReject}
                    disabled={isApproving || isRejecting}
                >
                    <XCircle className="h-4 w-4" />
                    {t("bulk.rejectAll")}
                </Button>

                <Button
                    variant="ghost"
                    size="sm"
                    onClick={onClear}
                    aria-label={t("bulk.clear")}
                    disabled={isApproving || isRejecting}
                >
                    <X className="h-4 w-4" />
                </Button>
            </div>
        </div>
    );
}
