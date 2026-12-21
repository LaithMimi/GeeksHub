import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { http, HttpResponse } from "msw";
import { describe, it, expect, vi } from "vitest";
import { server } from "@/test/mocks/server";
import ModerationQueue from "../ModerationQueue";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
// The detail sheet pulls in the PDF viewer (needs DOMMatrix, absent in jsdom);
// these tests only cover the table.
vi.mock("@/features/admin/components/RequestDetailSheet", () => ({ RequestDetailSheet: () => null }));

type Wire = Record<string, unknown>;

function req(i: number): Wire {
    return {
        id: `req-${i}`,
        user_id: "u1",
        uploader_name: "Student A",
        course_id: "c1",
        course_name: "Intro to SE",
        lecturer_id: "l1",
        lecturer_name: "Dr. Test",
        type: "Exam",
        type_id: "t1",
        title: `Request ${i}`,
        academic_year: 1,
        material_year: 2025,
        status: "pending",
        created_at: new Date(2026, 0, 1, 0, i).toISOString(),
    };
}

/** Serves a fake queue of `total` rows, paged like the backend, and records every query. */
function mockQueue(total: number, totalsByStatus: Record<string, number> = {}) {
    const calls: URLSearchParams[] = [];
    server.use(
        http.get("/api/v1/admin/requests/stats", () =>
            HttpResponse.json({ pending: total, approvedToday: 0, rejectedToday: 0 })),
        http.get("/api/v1/admin/requests", ({ request }) => {
            const params = new URL(request.url).searchParams;
            calls.push(params);
            const page = Number(params.get("page"));
            const limit = Number(params.get("limit"));
            const search = params.get("search")?.toLowerCase();
            const status = params.get("status") ?? "pending";
            let rows = Array.from({ length: totalsByStatus[status] ?? total }, (_, i) => req(i + 1));
            if (search) rows = rows.filter((r) => String(r.title).toLowerCase().includes(search));
            return HttpResponse.json({
                data: rows.slice((page - 1) * limit, page * limit),
                total: rows.length,
                page,
                limit,
            });
        }),
    );
    return calls;
}

function renderQueue() {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(
        <QueryClientProvider client={qc}>
            <MemoryRouter><ModerationQueue /></MemoryRouter>
        </QueryClientProvider>,
    );
}

describe("ModerationQueue server paging", () => {
    it("asks the server for the first pending page", async () => {
        const calls = mockQueue(3);
        renderQueue();

        expect(await screen.findByText("Request 1")).toBeInTheDocument();
        const first = calls[0];
        expect(first.get("status")).toBe("pending");
        expect(first.get("page")).toBe("1");
        expect(first.get("limit")).toBe("25");
        expect(first.has("search")).toBe(false);
        expect(first.has("order")).toBe(false);
    });

    it("pages through the server's results", async () => {
        const calls = mockQueue(30);
        const user = userEvent.setup();
        renderQueue();

        expect(await screen.findByText("Request 1")).toBeInTheDocument();
        expect(screen.getByText("Page 1 of 2")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: /previous/i })).toBeDisabled();

        await user.click(screen.getByRole("button", { name: /next/i }));

        expect(await screen.findByText("Request 26")).toBeInTheDocument();
        expect(screen.queryByText("Request 1")).not.toBeInTheDocument();
        expect(screen.getByText("Page 2 of 2")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: /next/i })).toBeDisabled();
        expect(calls.at(-1)?.get("page")).toBe("2");
    });

    it("sends search to the server and restarts from page 1", async () => {
        const calls = mockQueue(30);
        const user = userEvent.setup();
        renderQueue();

        await screen.findByText("Request 1");
        await user.click(screen.getByRole("button", { name: /next/i }));
        await screen.findByText("Request 26");

        await user.type(screen.getByPlaceholderText(/search/i), "Request 27");

        await waitFor(() => expect(calls.at(-1)?.get("search")).toBe("Request 27"));
        expect(calls.at(-1)?.get("page")).toBe("1");
        expect(await screen.findByText("Page 1 of 1")).toBeInTheDocument();
        expect(screen.getByText("Request 27")).toBeInTheDocument();
    });

    it("toggles submission order on the server", async () => {
        const calls = mockQueue(3);
        const user = userEvent.setup();
        renderQueue();

        await screen.findByText("Request 1");
        await user.click(screen.getByRole("button", { name: /oldest first/i }));

        await waitFor(() => expect(calls.at(-1)?.get("order")).toBe("desc"));
        expect(screen.getByRole("button", { name: /newest first/i })).toBeInTheDocument();
    });

    it("opens a new tab on page 1 even after paging deep into another", async () => {
        const calls = mockQueue(30, { approved: 3 });
        const user = userEvent.setup();
        renderQueue();

        await screen.findByText("Request 1");
        await user.click(screen.getByRole("button", { name: /next/i }));
        await screen.findByText("Request 26");

        await user.click(screen.getByRole("tab", { name: /approved/i }));

        expect(await screen.findByText("Page 1 of 1")).toBeInTheDocument();
        const approvedCalls = calls.filter((c) => c.get("status") === "approved");
        expect(approvedCalls.length).toBeGreaterThan(0);
        // Never asks for the pending tab's page 2 under the new filter.
        expect(approvedCalls.every((c) => c.get("page") === "1")).toBe(true);
    });

    it("starts from page 1 again when returning to a tab paged earlier", async () => {
        const calls = mockQueue(30, { approved: 3 });
        const user = userEvent.setup();
        renderQueue();

        await screen.findByText("Request 1");
        await user.click(screen.getByRole("button", { name: /next/i }));
        await screen.findByText("Request 26");

        await user.click(screen.getByRole("tab", { name: /approved/i }));
        expect(await screen.findByText("Page 1 of 1")).toBeInTheDocument();

        const before = calls.length;
        await user.click(screen.getByRole("tab", { name: /pending/i }));

        expect(await screen.findByText("Page 1 of 2")).toBeInTheDocument();
        expect(screen.getByText("Request 1")).toBeInTheDocument();
        const pendingAfterReturn = calls.slice(before).filter((c) => c.get("status") === "pending");
        // Never asks for the pending tab's old page 2 again.
        expect(pendingAfterReturn.every((c) => c.get("page") === "1")).toBe(true);
    });

    it("stays usable when the first fetch fails (no render loop)", async () => {
        const errors = vi.spyOn(console, "error").mockImplementation(() => {});
        server.use(
            http.get("/api/v1/admin/requests/stats", () =>
                HttpResponse.json({ pending: 0, approvedToday: 0, rejectedToday: 0 })),
            http.get("/api/v1/admin/requests", () => HttpResponse.json({ detail: "boom" }, { status: 500 })),
        );
        renderQueue();

        expect(await screen.findByText("No results.")).toBeInTheDocument();
        // Give a would-be update loop time to blow up.
        await new Promise((r) => setTimeout(r, 100));
        const loopErrors = errors.mock.calls.filter((args) =>
            args.some((a) => String(a).includes("Maximum update depth")));
        expect(loopErrors).toEqual([]);
        expect(screen.getByPlaceholderText(/search/i)).toBeEnabled();
        errors.mockRestore();
    });
});
