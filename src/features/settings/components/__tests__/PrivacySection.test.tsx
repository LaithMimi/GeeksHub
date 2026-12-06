import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { http, HttpResponse } from "msw";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { server } from "@/test/mocks/server";
import { PrivacySection } from "../PrivacySection";
import type { User } from "@/types/domain";

const auth = vi.hoisted(() => ({
    user: null as User | null,
    signOut: vi.fn(),
}));
vi.mock("@/features/auth/context/AuthContext", () => ({ useAuth: () => auth }));

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

const baseUser: User = {
    id: "u1",
    email: "student.a@post.jce.ac.il",
    displayName: "Student A",
    role: "STUDENT",
    avatarInitials: "S",
    hasPassword: true,
};

function renderSection() {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    return render(
        <QueryClientProvider client={qc}>
            <MemoryRouter initialEntries={["/settings"]}>
                <Routes>
                    <Route path="/settings" element={<PrivacySection />} />
                    <Route path="/auth" element={<p>auth page</p>} />
                </Routes>
            </MemoryRouter>
        </QueryClientProvider>,
    );
}

async function openDeleteDialog(user: ReturnType<typeof userEvent.setup>) {
    await user.click(screen.getByRole("button", { name: /^delete account$/i }));
    return screen.findByRole("dialog");
}

describe("PrivacySection", () => {
    beforeEach(() => {
        auth.user = { ...baseUser };
        auth.signOut.mockReset().mockResolvedValue(undefined);
        toast.success.mockReset();
        toast.error.mockReset();
    });

    describe("download my data", () => {
        const createObjectURL = vi.fn(() => "blob:export");
        const revokeObjectURL = vi.fn();
        let clicked: { download: string; href: string }[];

        beforeEach(() => {
            clicked = [];
            URL.createObjectURL = createObjectURL;
            URL.revokeObjectURL = revokeObjectURL;
            vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
                clicked.push({ download: this.download, href: this.href });
            });
        });
        afterEach(() => vi.restoreAllMocks());

        it("saves the server's JSON under the server's filename", async () => {
            server.use(http.get("/api/v1/me/export", () =>
                new HttpResponse(JSON.stringify({ profile: { user_id: "u1" } }), {
                    headers: {
                        "Content-Type": "application/json",
                        "Content-Disposition": 'attachment; filename="geekshub-export-2026-12-06.json"',
                    },
                }),
            ));
            const user = userEvent.setup();
            renderSection();
            await user.click(screen.getByRole("button", { name: /download/i }));

            await waitFor(() => expect(toast.success).toHaveBeenCalled());
            expect(clicked).toEqual([{ download: "geekshub-export-2026-12-06.json", href: "blob:export" }]);
            const blob = (createObjectURL.mock.calls.at(-1) as unknown as [Blob])[0];
            // Saved verbatim: keys are NOT camelCased like normal API responses.
            expect(await blob.text()).toContain('"user_id"');
        });

        it("explains a rate limit", async () => {
            server.use(http.get("/api/v1/me/export", () => HttpResponse.json({ error: "limit" }, { status: 429 })));
            const user = userEvent.setup();
            renderSection();
            await user.click(screen.getByRole("button", { name: /download/i }));
            await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/several times recently/i)));
            expect(clicked).toEqual([]);
        });
    });

    describe("delete account", () => {
        it("states what is deleted and that it can't be undone", async () => {
            const user = userEvent.setup();
            renderSection();
            const dialog = await openDeleteDialog(user);
            expect(dialog).toHaveTextContent(/every file you uploaded/i);
            expect(dialog).toHaveTextContent(/can't be undone/i);
            expect(screen.getByRole("button", { name: /delete my account/i })).toBeDisabled();
        });

        it("sends the password, signs out and redirects to /auth", async () => {
            const bodies: unknown[] = [];
            server.use(http.delete("/api/v1/me", async ({ request }) => {
                bodies.push(await request.json());
                return new HttpResponse(null, { status: 204 });
            }));
            const user = userEvent.setup();
            renderSection();
            await openDeleteDialog(user);
            await user.type(screen.getByLabelText("Password"), "Right#Pass1");
            await user.click(screen.getByRole("button", { name: /delete my account/i }));

            expect(await screen.findByText("auth page")).toBeInTheDocument();
            expect(bodies).toEqual([{ password: "Right#Pass1" }]);
            expect(auth.signOut).toHaveBeenCalledTimes(1);
            expect(toast.success).toHaveBeenCalled();
        });

        it("shows an inline error for a wrong password and stays put", async () => {
            server.use(http.delete("/api/v1/me", () =>
                HttpResponse.json({ detail: "Incorrect password." }, { status: 403 })));
            const user = userEvent.setup();
            renderSection();
            await openDeleteDialog(user);
            await user.type(screen.getByLabelText("Password"), "nope");
            await user.click(screen.getByRole("button", { name: /delete my account/i }));

            expect(await screen.findByText("Incorrect password.")).toHaveAttribute("role", "alert");
            expect(auth.signOut).not.toHaveBeenCalled();
            expect(screen.queryByText("auth page")).not.toBeInTheDocument();
        });

        it("explains the last-staff guard", async () => {
            server.use(http.delete("/api/v1/me", () =>
                HttpResponse.json({ detail: "You are the last admin." }, { status: 409 })));
            auth.user = { ...baseUser, role: "ADMIN" };
            const user = userEvent.setup();
            renderSection();
            await openDeleteDialog(user);
            await user.type(screen.getByLabelText("Password"), "Right#Pass1");
            await user.click(screen.getByRole("button", { name: /delete my account/i }));
            expect(await screen.findByText(/last person with your staff role/i)).toBeInTheDocument();
            expect(auth.signOut).not.toHaveBeenCalled();
        });

        it("asks accounts without a password to type their email (LTR input)", async () => {
            const bodies: unknown[] = [];
            server.use(http.delete("/api/v1/me", async ({ request }) => {
                bodies.push(await request.json());
                return new HttpResponse(null, { status: 204 });
            }));
            auth.user = { ...baseUser, hasPassword: false };
            const user = userEvent.setup();
            renderSection();
            await openDeleteDialog(user);

            expect(screen.queryByLabelText("Password")).not.toBeInTheDocument();
            const email = screen.getByLabelText("Email address");
            expect(email).toHaveAttribute("dir", "ltr");
            await user.type(email, " student.a@post.jce.ac.il ");
            await user.click(screen.getByRole("button", { name: /delete my account/i }));

            expect(await screen.findByText("auth page")).toBeInTheDocument();
            expect(bodies).toEqual([{ email: "student.a@post.jce.ac.il" }]);
        });
    });
});
