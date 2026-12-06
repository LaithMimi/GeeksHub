import { api, apiFetch } from "@/lib/apiClient";

export interface DataExport {
    blob: Blob;
    filename: string;
}

/** Password accounts confirm with `password`; accounts without one type their `email`. */
export type DeleteAccountConfirmation = { password: string } | { email: string };

const FILENAME_RE = /filename="?([^";]+)"?/i;

function fallbackFilename(): string {
    return `geekshub-export-${new Date().toISOString().slice(0, 10)}.json`;
}

/**
 * GET /me/export. Uses the raw fetch (not `api`) so the JSON is saved exactly as
 * the server sent it, without the snake_case → camelCase rewrite.
 */
export async function exportMyData(): Promise<DataExport> {
    const res = await apiFetch("/me/export");
    const disposition = res.headers.get("Content-Disposition") ?? "";
    const filename = disposition.match(FILENAME_RE)?.[1] ?? fallbackFilename();
    return { blob: await res.blob(), filename };
}

/** DELETE /me. The server clears the auth cookie on success (204). */
export function deleteMyAccount(confirmation: DeleteAccountConfirmation): Promise<void> {
    return api<void>("/me", {
        method: "DELETE",
        body: JSON.stringify(confirmation),
    });
}

/** Hand a Blob to the browser as a file download. */
export function saveBlob({ blob, filename }: DataExport): void {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    // Revoke on the next tick so the download has started in every browser.
    setTimeout(() => URL.revokeObjectURL(url), 0);
}
