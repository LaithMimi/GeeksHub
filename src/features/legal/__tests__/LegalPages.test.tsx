import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, it, expect, afterEach } from "vitest";
import i18n from "@/i18n";
import PrivacyPage from "../pages/PrivacyPage";
import TermsPage from "../pages/TermsPage";

function renderAt(page: React.ReactElement) {
    return render(<MemoryRouter>{page}</MemoryRouter>);
}

/** No {{placeholder}} may survive into rendered text. */
function expectNoRawPlaceholders(container: HTMLElement) {
    expect(container.textContent).not.toMatch(/\{\{\w+\}\}/);
}

describe("legal pages", () => {
    afterEach(async () => { await i18n.changeLanguage("en"); });

    it("renders the privacy policy with brand values filled in", () => {
        const { container } = renderAt(<PrivacyPage />);
        expect(screen.getByRole("heading", { level: 1, name: "Privacy Policy" })).toBeInTheDocument();
        expect(screen.getByRole("heading", { level: 2, name: "The AI assistant" })).toBeInTheDocument();
        expect(screen.getByText(/GeeksHub is a study platform for Azrieli College \(JCE\) students/)).toBeInTheDocument();
        expect(screen.getByText(/Google's Gemini API/)).toBeInTheDocument();
        expectNoRawPlaceholders(container);
    });

    it("renders the terms with the sign-up email domain", () => {
        const { container } = renderAt(<TermsPage />);
        expect(screen.getByRole("heading", { level: 1, name: "Terms of Use" })).toBeInTheDocument();
        expect(screen.getByText(/@post\.jce\.ac\.il email address/)).toBeInTheDocument();
        expectNoRawPlaceholders(container);
    });

    it("splits multi-paragraph sections into separate paragraphs", () => {
        renderAt(<PrivacyPage />);
        expect(screen.getByText(/^Your account:/).tagName).toBe("P");
        expect(screen.getByText(/^What you add:/).tagName).toBe("P");
    });

    it.each(["he", "ar"])("fills brand values in %s", async (lang) => {
        await i18n.changeLanguage(lang);
        const { container } = renderAt(<PrivacyPage />);
        expectNoRawPlaceholders(container);
        expect(container.textContent).toContain("GeeksHub");
    });

    it("declares a page-specific canonical and removes it on unmount", () => {
        const { unmount } = renderAt(<TermsPage />);
        const links = document.head.querySelectorAll('link[rel="canonical"]');
        expect(links).toHaveLength(1);
        expect(links[0]).toHaveAttribute("href", "https://geekshub.questagency.ai/terms");
        unmount();
        expect(document.head.querySelector('link[rel="canonical"]')).toBeNull();
    });

    it("links back to sign-in and between the two documents", () => {
        renderAt(<TermsPage />);
        expect(screen.getByRole("link", { name: /back to geekshub/i })).toHaveAttribute("href", "/auth");
        expect(screen.getByRole("link", { name: "Privacy" })).toHaveAttribute("href", "/privacy");
        expect(screen.getByRole("link", { name: "Terms" })).toHaveAttribute("href", "/terms");
    });
});
