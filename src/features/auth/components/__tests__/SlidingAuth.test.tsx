import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi, afterEach } from "vitest";
import SlidingAuth from "../SlidingAuth";

vi.mock("@/features/auth/components/forms/SignInForm", () => ({
    default: () => <input aria-label="sign-in field" />,
}));
vi.mock("@/features/auth/components/forms/SignUpForm", () => ({
    default: () => <input aria-label="sign-up field" />,
}));
vi.mock("@/features/auth/components/forms/ForgotForm", () => ({
    default: () => <input aria-label="forgot field" />,
}));

function setViewport(desktop: boolean) {
    vi.stubGlobal("matchMedia", (query: string) => ({
        matches: query.includes("min-width") ? desktop : false,
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
    }));
}

/** The sliding panel (or overlay half) that contains `el`. */
function panelOf(el: HTMLElement) {
    return el.closest("[inert], .absolute") as HTMLElement;
}

afterEach(() => vi.unstubAllGlobals());

describe("SlidingAuth", () => {
    it("mounts a single layout on desktop, so form field ids are never duplicated", () => {
        setViewport(true);
        render(<SlidingAuth />);
        expect(screen.getAllByLabelText("sign-in field", { selector: "input" })).toHaveLength(1);
        expect(screen.getAllByLabelText("sign-up field", { selector: "input" })).toHaveLength(1);
    });

    it("mounts only the mobile card below the md breakpoint", () => {
        setViewport(false);
        render(<SlidingAuth />);
        expect(screen.getAllByLabelText("sign-in field")).toHaveLength(1);
        expect(screen.queryByLabelText("sign-up field")).not.toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Sign In", pressed: true })).toBeInTheDocument();
    });

    it("keeps the hidden sign-up panel and its overlay button out of the tab order", () => {
        setViewport(true);
        render(<SlidingAuth />);
        expect(panelOf(screen.getByLabelText("sign-up field"))).toHaveAttribute("inert");
        expect(panelOf(screen.getByLabelText("sign-in field"))).not.toHaveAttribute("inert");
        // Overlay: only the "Sign Up" switch is live while signing in.
        expect(screen.getByRole("button", { name: "Sign In" }).closest("[inert]")).not.toBeNull();
        expect(screen.getByRole("button", { name: "Sign Up" }).closest("[inert]")).toBeNull();
    });

    it("swaps inert panels and moves focus into the panel that slides in", async () => {
        setViewport(true);
        const user = userEvent.setup();
        render(<SlidingAuth />);

        await user.click(screen.getByRole("button", { name: "Sign Up" }));

        const signUp = screen.getByLabelText("sign-up field");
        expect(panelOf(signUp)).not.toHaveAttribute("inert");
        expect(panelOf(screen.getByLabelText("sign-in field"))).toHaveAttribute("inert");
        expect(signUp).toHaveFocus();
    });
});
