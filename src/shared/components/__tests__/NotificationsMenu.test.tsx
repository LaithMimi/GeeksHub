import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { http, HttpResponse } from "msw";
import { describe, it, expect } from "vitest";
import { server } from "@/test/mocks/server";
import { NotificationsMenu } from "../NotificationsMenu";

// Radix DropdownMenu measures itself; jsdom has no ResizeObserver.
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

const REJECTED = {
    id: "n1",
    kind: "material_rejected",
    title: "Upload Rejected",
    message: 'Your upload "Midterm" was rejected.',
    created_at: "2026-12-06T18:15:55Z",
    read: false,
    link: "/uploads",
};

function mockApi(items: unknown[], unread: number) {
    const reads: string[] = [];
    server.use(
        http.get("/api/v1/me/notifications", () => HttpResponse.json(items)),
        http.get("/api/v1/me/notifications/unread-count", () => HttpResponse.json({ count: unread })),
        http.patch("/api/v1/me/notifications/:id/read", ({ params }) => {
            reads.push(String(params.id));
            return HttpResponse.json({ ok: true });
        }),
    );
    return reads;
}

function renderMenu() {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(
        <QueryClientProvider client={qc}>
            <MemoryRouter initialEntries={["/admin/requests"]}>
                <Routes>
                    <Route path="/admin/requests" element={<NotificationsMenu />} />
                    <Route path="/uploads" element={<p>uploads page</p>} />
                </Routes>
            </MemoryRouter>
        </QueryClientProvider>,
    );
}

describe("NotificationsMenu", () => {
    it("shows the unread dot when there are unread notifications", async () => {
        mockApi([REJECTED], 1);
        renderMenu();
        expect(await screen.findByTestId("notifications-unread-dot")).toBeInTheDocument();
    });

    it("hides the unread dot when everything is read", async () => {
        mockApi([{ ...REJECTED, read: true }], 0);
        renderMenu();
        await waitFor(() => expect(screen.getByRole("button", { name: "Notifications" })).toBeInTheDocument());
        expect(screen.queryByTestId("notifications-unread-dot")).not.toBeInTheDocument();
    });

    it("shows the empty state", async () => {
        mockApi([], 0);
        const user = userEvent.setup();
        renderMenu();
        await user.click(screen.getByRole("button", { name: "Notifications" }));
        expect(await screen.findByText("No new notifications")).toBeInTheDocument();
    });

    it("opening an unread notification marks it read and navigates to its link", async () => {
        const reads = mockApi([REJECTED], 1);
        const user = userEvent.setup();
        renderMenu();
        await screen.findByTestId("notifications-unread-dot");
        await user.click(screen.getByRole("button", { name: "Notifications" }));
        await user.click(await screen.findByText("Upload Rejected"));
        expect(await screen.findByText("uploads page")).toBeInTheDocument();
        await waitFor(() => expect(reads).toEqual(["n1"]));
    });

    it("does not navigate for an off-site link", async () => {
        mockApi([{ ...REJECTED, read: true, link: "//evil.example" }], 0);
        const user = userEvent.setup();
        renderMenu();
        await user.click(screen.getByRole("button", { name: "Notifications" }));
        await user.click(await screen.findByText("Upload Rejected"));
        expect(screen.queryByText("uploads page")).not.toBeInTheDocument();
    });
});
