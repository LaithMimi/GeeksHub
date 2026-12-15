import { render, screen } from "@testing-library/react";
import { describe, it, expect } from "vitest";
import { MarkdownMessage } from "../MarkdownMessage";

describe("MarkdownMessage", () => {
    it("renders lists, bold, inline code and fenced code blocks", () => {
        const md = [
            "Key ideas:",
            "",
            "- **Big-O** bounds growth",
            "- use `O(n log n)` sorts",
            "",
            "```python",
            "print('hi')",
            "```",
        ].join("\n");
        const { container } = render(<MarkdownMessage content={md} />);

        expect(screen.getAllByRole("listitem")).toHaveLength(2);
        expect(screen.getByText("Big-O").tagName).toBe("STRONG");
        expect(screen.getByText("O(n log n)").tagName).toBe("CODE");
        const pre = container.querySelector("pre");
        expect(pre).toHaveTextContent("print('hi')");
        expect(pre).toHaveAttribute("dir", "ltr");
        expect(container).not.toHaveTextContent("**");
        expect(container).not.toHaveTextContent("```");
    });

    it("renders GFM tables", () => {
        render(<MarkdownMessage content={"| a | b |\n|---|---|\n| 1 | 2 |"} />);
        expect(screen.getByRole("table")).toBeInTheDocument();
        expect(screen.getAllByRole("cell")).toHaveLength(2);
    });

    it("does not render raw HTML from the reply", () => {
        const { container } = render(<MarkdownMessage content={'<img src=x onerror="alert(1)"> hi'} />);
        expect(container.querySelector("img")).toBeNull();
    });

    it("opens links in a new tab without an opener", () => {
        render(<MarkdownMessage content="[docs](https://example.com)" />);
        const link = screen.getByRole("link", { name: "docs" });
        expect(link).toHaveAttribute("target", "_blank");
        expect(link).toHaveAttribute("rel", "noopener noreferrer");
    });
});

describe("MarkdownMessage list numbering and footnotes", () => {
    it("keeps an ordered list's starting number", () => {
        const { container } = render(<MarkdownMessage content={"3. third\n4. fourth"} />);
        expect(container.querySelector("ol")).toHaveAttribute("start", "3");
    });

    it("links footnote references to their notes in the same tab", () => {
        const { container } = render(<MarkdownMessage content={"Claim[^1]\n\n[^1]: Source."} />);
        const ref = container.querySelector('a[href^="#"]');
        expect(ref).not.toBeNull();
        expect(ref).not.toHaveAttribute("target");
        const targetId = decodeURIComponent(ref!.getAttribute("href")!.slice(1));
        expect(container.querySelector(`[id="${targetId}"]`)).not.toBeNull();
    });
});
