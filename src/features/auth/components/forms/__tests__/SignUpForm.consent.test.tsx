import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, it, expect, vi } from "vitest";
import SignUpForm from "../SignUpForm";

vi.mock("@/features/auth/context/AuthContext", () => ({ useAuth: () => ({ signUp: vi.fn() }) }));
vi.mock("@/features/courses/hooks/useCatalog", () => ({
    useMajors: () => ({ data: [], isLoading: false, isError: false }),
}));

describe("SignUpForm consent", () => {
    it("links the terms and privacy policy and discloses the AI provider", () => {
        render(<MemoryRouter><SignUpForm /></MemoryRouter>);
        expect(screen.getByRole("link", { name: "Terms of Use" })).toHaveAttribute("href", "/terms");
        expect(screen.getByRole("link", { name: "Privacy Policy" })).toHaveAttribute("href", "/privacy");
        expect(screen.getByText(/sent to Google Gemini/)).toBeInTheDocument();
    });
});
