import { render, screen, waitFor, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { http, HttpResponse, delay } from "msw";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { server } from "@/test/mocks/server";
import SignInForm from "../SignInForm";

// Radix Checkbox measures itself; jsdom has no ResizeObserver.
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

const signIn = vi.fn();
vi.mock("@/features/auth/context/AuthContext", () => ({ useAuth: () => ({ signIn }) }));

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

const NOT_VERIFIED = { message: "verify first", code: "email_not_verified" };
const RESEND_BUTTON = /resend verification email/i;

function renderForm() {
    return render(<MemoryRouter><SignInForm /></MemoryRouter>);
}

async function submit(user: ReturnType<typeof userEvent.setup>, email = "Student.A@post.jce.ac.il ") {
    await user.type(screen.getByLabelText("Email address"), email);
    await user.type(screen.getByLabelText("Password"), "Valid#Pass1");
    await user.click(screen.getByRole("button", { name: /^sign in$/i }));
}

describe("SignInForm resend verification", () => {
    beforeEach(() => {
        signIn.mockReset();
        toast.success.mockReset();
        toast.error.mockReset();
        sessionStorage.clear();
    });

    it("does not offer resend for a wrong password", async () => {
        signIn.mockRejectedValue({ message: "Invalid email or password." });
        const user = userEvent.setup();
        renderForm();
        await submit(user);
        expect(await screen.findByText("Invalid email or password.")).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: RESEND_BUTTON })).not.toBeInTheDocument();
    });

    it("resends for the submitted email, then locks into a cooldown", async () => {
        signIn.mockRejectedValue(NOT_VERIFIED);
        const bodies: unknown[] = [];
        server.use(http.post("/api/v1/resend-verification", async ({ request }) => {
            bodies.push(await request.json());
            await delay(50);
            return HttpResponse.json({ message: "ok" });
        }));
        const user = userEvent.setup();
        renderForm();
        await submit(user);

        expect(await screen.findByText(/isn't verified yet/i)).toBeInTheDocument();
        const button = screen.getByRole("button", { name: RESEND_BUTTON });

        // A double click sends exactly one request.
        await user.dblClick(button);
        await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
        expect(bodies).toEqual([{ email: "student.a@post.jce.ac.il" }]);

        const cooled = screen.getByRole("button", { name: /resend available in \d+s/i });
        expect(cooled).toBeDisabled();
        await user.click(cooled);
        expect(bodies).toHaveLength(1);
    });

    it("hides the button once the email is edited", async () => {
        signIn.mockRejectedValue(NOT_VERIFIED);
        const user = userEvent.setup();
        renderForm();
        await submit(user);
        expect(await screen.findByRole("button", { name: RESEND_BUTTON })).toBeInTheDocument();

        await user.type(screen.getByLabelText("Email address"), "x");
        expect(screen.queryByRole("button", { name: RESEND_BUTTON })).not.toBeInTheDocument();
    });

    it("shows a friendly message when rate-limited and keeps the button locked", async () => {
        signIn.mockRejectedValue(NOT_VERIFIED);
        server.use(http.post("/api/v1/resend-verification", () =>
            HttpResponse.json({ error: "Rate limit exceeded: 3 per 1 hour" }, { status: 429 })));
        const user = userEvent.setup();
        renderForm();
        await submit(user);
        await user.click(await screen.findByRole("button", { name: RESEND_BUTTON }));

        await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Too many requests. Please wait a while before trying again."));
        expect(screen.getByRole("button", { name: /resend available in/i })).toBeDisabled();
    });

    it("shows an error on network failure without unlocking immediately", async () => {
        signIn.mockRejectedValue(NOT_VERIFIED);
        server.use(http.post("/api/v1/resend-verification", () => HttpResponse.error()));
        const user = userEvent.setup();
        renderForm();
        await submit(user);
        await user.click(await screen.findByRole("button", { name: RESEND_BUTTON }));

        await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/couldn't send/i)));
        expect(screen.getByRole("button", { name: /resend available in/i })).toBeDisabled();
    });

    it("keeps the cooldown across a remount", async () => {
        signIn.mockRejectedValue(NOT_VERIFIED);
        server.use(http.post("/api/v1/resend-verification", () => HttpResponse.json({ message: "ok" })));
        const user = userEvent.setup();
        const { unmount } = renderForm();
        await submit(user);
        await user.click(await screen.findByRole("button", { name: RESEND_BUTTON }));
        await waitFor(() => expect(toast.success).toHaveBeenCalled());
        unmount();

        renderForm();
        await submit(user);
        expect(await screen.findByRole("button", { name: /resend available in/i })).toBeDisabled();
    });

    it("does not update state after unmounting mid-request", async () => {
        signIn.mockRejectedValue(NOT_VERIFIED);
        let release!: () => void;
        server.use(http.post("/api/v1/resend-verification", async () => {
            await new Promise<void>((r) => { release = r; });
            return HttpResponse.json({ message: "ok" });
        }));
        const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
        const user = userEvent.setup();
        const { unmount } = renderForm();
        await submit(user);
        await user.click(await screen.findByRole("button", { name: RESEND_BUTTON }));
        await waitFor(() => expect(release).toBeTypeOf("function"));
        unmount();
        await act(async () => { release(); await delay(20); });

        expect(toast.success).not.toHaveBeenCalled();
        expect(errorSpy).not.toHaveBeenCalled();
        errorSpy.mockRestore();
    });
});
