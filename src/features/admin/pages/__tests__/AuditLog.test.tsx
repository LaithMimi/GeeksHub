import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { http, HttpResponse } from "msw";
import { describe, it, expect } from "vitest";
import { server } from "@/test/mocks/server";
import AuditLog from "../AuditLog";

function entry(i: number) {
    return {
        id: `log-${i}`,
        timestamp: new Date(2026, 0, 1, 0, 60 - i).toISOString(),
        actorId: "a1",
        actorName: "Admin User",
        action: "approve",
        targetType: "file_request",
        targetIds: ["x"],
        metaData: { targetName: `Entry ${i}` },
    };
}

/** Serves `total` fake entries, paged and searched like the backend, and records every query. */
function mockAudit(total: number) {
    const calls: URLSearchParams[] = [];
    server.use(
        http.get("/api/v1/admin/audit-logs", ({ request }) => {
            const params = new URL(request.url).searchParams;
            calls.push(params);
            const page = Number(params.get("page"));
            const limit = Number(params.get("limit"));
            const search = params.get("search")?.toLowerCase();
            let rows = Array.from({ length: total }, (_, i) => entry(i + 1));
            if (search) rows = rows.filter((r) => r.metaData.targetName.toLowerCase().includes(search));
            return HttpResponse.json({ data: rows.slice((page - 1) * limit, page * limit), total: rows.length, page, limit });
        }),
    );
    return calls;
}

function renderAudit() {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(
        <QueryClientProvider client={qc}>
            <MemoryRouter><AuditLog /></MemoryRouter>
        </QueryClientProvider>,
    );
}

describe("AuditLog server paging", () => {
    it("asks the server for the first page and shows its entries", async () => {
        const calls = mockAudit(3);
        renderAudit();

        expect(await screen.findByText(/Entry 1\b/)).toBeInTheDocument();
        expect(calls[0].get("page")).toBe("1");
        expect(calls[0].get("limit")).toBe("25");
        expect(calls[0].has("search")).toBe(false);
        // A single page needs no pager.
        expect(screen.queryByRole("button", { name: /next/i })).not.toBeInTheDocument();
    });

    it("pages through the server's entries", async () => {
        const calls = mockAudit(30);
        const user = userEvent.setup();
        renderAudit();

        await screen.findByText(/Entry 1\b/);
        expect(screen.getByText("Page 1 of 2")).toBeInTheDocument();

        await user.click(screen.getByRole("button", { name: /next/i }));

        expect(await screen.findByText(/Entry 26\b/)).toBeInTheDocument();
        expect(screen.getByText("Page 2 of 2")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: /next/i })).toBeDisabled();
        expect(calls.at(-1)?.get("page")).toBe("2");
    });

    it("searches on the server and starts again from page 1", async () => {
        const calls = mockAudit(30);
        const user = userEvent.setup();
        renderAudit();

        await screen.findByText(/Entry 1\b/);
        await user.click(screen.getByRole("button", { name: /next/i }));
        await screen.findByText(/Entry 26\b/);

        await user.type(screen.getByPlaceholderText(/search/i), "entry 27");

        expect(await screen.findByText(/Entry 27\b/)).toBeInTheDocument();
        await waitFor(() => expect(screen.queryByText(/Entry 26\b/)).not.toBeInTheDocument());
        const searched = calls.filter((c) => c.get("search") === "entry 27");
        expect(searched.length).toBeGreaterThan(0);
        expect(searched.every((c) => c.get("page") === "1")).toBe(true);
    });

    it("says nothing matched when a search finds nothing", async () => {
        mockAudit(3);
        const user = userEvent.setup();
        renderAudit();

        await screen.findByText(/Entry 1\b/);
        await user.type(screen.getByPlaceholderText(/search/i), "zzz");

        expect(await screen.findByText("No entries match your search.")).toBeInTheDocument();
    });

    it("says the log is empty when there are no entries at all", async () => {
        mockAudit(0);
        renderAudit();

        expect(await screen.findByText(/No audit entries yet/)).toBeInTheDocument();
    });
});
