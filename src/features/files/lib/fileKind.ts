/** How the in-app viewer can show a file. */
export type FileKind = "pdf" | "image" | "other";

const IMAGE_EXTENSIONS = [".png", ".jpg", ".jpeg"];

function extensionOf(value: string): string {
    let path = value;
    try {
        path = new URL(value).pathname; // signed URLs carry a query string
    } catch {
        // Not a URL (a title or a bare path): use it as is.
    }
    const match = /\.[a-z0-9]+$/i.exec(path.toLowerCase());
    return match ? match[0] : "";
}

function kindFromExtension(ext: string): FileKind | null {
    if (ext === ".pdf") return "pdf";
    if (IMAGE_EXTENSIONS.includes(ext)) return "image";
    return ext ? "other" : null;
}

/**
 * Decides whether a file renders as a PDF, an image, or not at all.
 *
 * The backend's contentType wins; without it (older API responses) the signed
 * URL's path, then the title's extension, decide. With no signal at all it is
 * treated as a PDF, since approval converts PPTX uploads to PDF.
 */
export function fileKind(file: { title: string; downloadUrl?: string; contentType?: string }): FileKind {
    const type = file.contentType?.toLowerCase();
    if (type) {
        if (type === "application/pdf") return "pdf";
        if (type.startsWith("image/")) return "image";
        return "other";
    }
    if (file.downloadUrl) {
        const kind = kindFromExtension(extensionOf(file.downloadUrl));
        if (kind) return kind;
    }
    // Titles are free text ("Chapter 3.1"), so only a known image extension counts.
    return kindFromExtension(extensionOf(file.title)) === "image" ? "image" : "pdf";
}
