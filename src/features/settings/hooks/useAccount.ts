import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
    deleteMyAccount,
    exportMyData,
    saveBlob,
    type DeleteAccountConfirmation,
} from "../services/accountService";

/** Downloads the caller's data export (GET /me/export) as a JSON file. */
export function useExportMyData() {
    return useMutation({
        mutationFn: exportMyData,
        onSuccess: saveBlob,
    });
}

/**
 * Deletes the caller's account (DELETE /me). On success every cached query is
 * dropped, since all of it belonged to the deleted user; signing out and
 * redirecting is left to the caller.
 */
export function useDeleteAccount() {
    const qc = useQueryClient();
    return useMutation({
        mutationFn: (confirmation: DeleteAccountConfirmation) => deleteMyAccount(confirmation),
        onSuccess: () => qc.clear(),
    });
}
