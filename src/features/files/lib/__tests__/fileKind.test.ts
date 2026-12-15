import { describe, it, expect } from "vitest";
import { fileKind } from "../fileKind";

describe("fileKind", () => {
    it("trusts the backend's contentType first", () => {
        expect(fileKind({ title: "x.pdf", contentType: "image/png" })).toBe("image");
        expect(fileKind({ title: "photo.png", contentType: "application/pdf" })).toBe("pdf");
        expect(fileKind({ title: "x", contentType: "application/octet-stream" })).toBe("other");
    });

    it("falls back to the signed URL's path, ignoring its query string", () => {
        expect(fileKind({ title: "Lecture", downloadUrl: "https://s.example/c/photo.JPG?X-Goog-Signature=a.pdf" })).toBe("image");
        expect(fileKind({ title: "Lecture", downloadUrl: "https://s.example/c/notes.pdf?sig=1" })).toBe("pdf");
        expect(fileKind({ title: "Lecture", downloadUrl: "https://s.example/c/deck.pptx" })).toBe("other");
    });

    it("uses only an image extension from free-text titles", () => {
        expect(fileKind({ title: "board.jpeg" })).toBe("image");
        expect(fileKind({ title: "Chapter 3.1" })).toBe("pdf");
        expect(fileKind({ title: "Midterm 2024" })).toBe("pdf");
    });
});
