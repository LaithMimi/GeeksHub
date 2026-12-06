import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { http, HttpResponse } from "msw";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { server } from "@/test/mocks/server";
import ReportsPage from "../ReportsPage";
import AdminHome from "../AdminHome";

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

type Wire = Record<string, unknown>;

function report(overrides: Wire = {}): Wire {
    return {
        id: "r1",
        materialId: "m1",
        materialTitle: "Midterm 2024",
        courseId: "c1",
        courseName: "Intro to SE",
        uploader: { id: "u1", name: "Student A" },
        reporter: { id: "u2", name: "Student B" },
        reason: "copyright",
        details: "Scanned from the textbook",
        status: "open",
        resolvedBy: null,
        resolvedAt: null,
        resolutionNote: null,
        createdAt: new Date(Date.now() - 3_600_000).toISOString(),
        openOnFile: 1,
        ...overrides,
    };
}

function withProviders(ui: React.ReactNode) {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    return render(
        <QueryClientProvider client={qc}>
            <MemoryRouter>{ui}</MemoryRouter>
        </QueryClientProvider>,
    );
}

function mockList(byStatus: Record<string, Wire[]>, open = byStatus.open?.length ?? 0) {
    server.use(
        http.get("/api/v1/admin/reports", ({ request }) => {
            const status = new URL(request.url).searchParams.get("status") ?? "open";
            return HttpResponse.json(byStatus[status] ?? []);
        }),
        http.get("/api/v1/admin/reports/count", () => HttpResponse.json({ open })),
    );
}

describe("ReportsPage", () => {
    beforeEach(() => {
        toast.success.mockReset();
        toast.info.mockReset();
        toast.error.mockReset();
    });

    it("lists open reports with reason, file, people and pile-up", async () => {
        mockList({ open: [report({ openOnFile: 3 })] });
        withProviders(<ReportsPage />);

        const card = (await screen.findByText("Midterm 2024")).closest("li")!;
        expect(within(card).getByText("Copyright")).toBeInTheDocument();
        expect(within(card).getByText("3 open reports on this file")).toBeInTheDocument();
        expect(within(card).getByText(/uploaded by Student A/)).toBeInTheDocument();
        expect(within(card).getByText(/Reported by Student B/)).toBeInTheDocument();
        expect(within(card).getByText("Scanned from the textbook")).toBeInTheDocument();
        expect(within(card).getByRole("link", { name: /Midterm 2024/ })).toHaveAttribute("href", "/courses/c1/files/m1");
        // The open filter carries the count.
        expect(await screen.findByRole("radio", { name: /Open\s*1/ })).toHaveAttribute("aria-checked", "true");
    });

    it("pages with Show more and keeps loaded reports if the next page fails", async () => {
        const firstPage = Array.from({ length: 50 }, (_, i) =>
            report({ id: `r${i}`, materialId: `m${i}`, materialTitle: `File ${i}` }));
        let fail = false;
        server.use(
            http.get("/api/v1/admin/reports", ({ request }) => {
                const offset = Number(new URL(request.url).searchParams.get("offset") ?? 0);
                if (offset === 0) return HttpResponse.json(firstPage);
                if (fail) return HttpResponse.json({ detail: "boom" }, { status: 500 });
                return HttpResponse.json([report({ id: "r50", materialId: "m50", materialTitle: "File 50" })]);
            }),
            http.get("/api/v1/admin/reports/count", () => HttpResponse.json({ open: 51 })),
        );
        withProviders(<ReportsPage />);
        const user = userEvent.setup();

        expect(await screen.findByText("File 0")).toBeInTheDocument();
        fail = true;
        await user.click(screen.getByRole("button", { name: "Show more" }));
        await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Couldn't load reports."));
        expect(screen.getByText("File 49")).toBeInTheDocument(); // still listed
        expect(screen.queryByRole("alert")).not.toBeInTheDocument();

        fail = false;
        await user.click(screen.getByRole("button", { name: "Show more" }));
        expect(await screen.findByText("File 50")).toBeInTheDocument();
        await waitFor(() => expect(screen.queryByRole("button", { name: "Show more" })).not.toBeInTheDocument());
    });

    it("dismisses with a note to the reporter", async () => {
        mockList({ open: [report()] });
        let body: unknown;
        server.use(http.post("/api/v1/admin/reports/r1/dismiss", async ({ request }) => {
            body = await request.json();
            return HttpResponse.json({ status: "dismissed", closed: 1 });
        }));
        const user = userEvent.setup();
        withProviders(<ReportsPage />);

        await user.click(await screen.findByRole("button", { name: "Dismiss" }));
        expect(screen.getByText("Dismiss this report? The file stays as it is.")).toBeInTheDocument();
        await user.type(screen.getByRole("textbox", { name: /Note to the reporter/ }), "  Looks right  ");
        await user.click(screen.getByRole("button", { name: "Dismiss report" }));

        await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Report dismissed."));
        expect(body).toEqual({ note: "Looks right" });
    });

    it("warns before deleting and closes every open report on the file", async () => {
        mockList({ open: [report({ openOnFile: 2 })] });
        let body: unknown;
        server.use(http.post("/api/v1/admin/reports/r1/resolve", async ({ request }) => {
            body = await request.json();
            return HttpResponse.json({ status: "resolved", deletedFile: true, closed: 2 });
        }));
        const user = userEvent.setup();
        withProviders(<ReportsPage />);

        await user.click(await screen.findByRole("button", { name: "Delete file" }));
        expect(screen.getByRole("alert")).toHaveTextContent("closes all 2 open reports");
        await user.click(screen.getByRole("button", { name: "Delete file" }));

        await waitFor(() => expect(toast.success).toHaveBeenCalledWith("File deleted and 2 reports closed."));
        expect(body).toEqual({ delete_file: true });
    });

    it("cancels a decision without sending anything", async () => {
        mockList({ open: [report()] });
        const resolve = vi.fn();
        server.use(http.post("/api/v1/admin/reports/r1/resolve", () => { resolve(); return HttpResponse.json({}); }));
        const user = userEvent.setup();
        withProviders(<ReportsPage />);

        await user.click(await screen.findByRole("button", { name: "Mark resolved" }));
        await user.keyboard("{Escape}");
        expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Dismiss" })).toBeInTheDocument();
        expect(resolve).not.toHaveBeenCalled();
    });

    it("tells staff when someone else already closed the report", async () => {
        mockList({ open: [report()] });
        server.use(http.post("/api/v1/admin/reports/r1/resolve", () =>
            HttpResponse.json({ detail: "This report is already closed." }, { status: 409 })));
        const user = userEvent.setup();
        withProviders(<ReportsPage />);

        await user.click(await screen.findByRole("button", { name: "Mark resolved" }));
        await user.click(screen.getAllByRole("button", { name: "Mark resolved" }).at(-1)!);
        await waitFor(() => expect(toast.info).toHaveBeenCalledWith("Someone already closed this report."));
    });

    it("shows closed reports with who closed them and no actions", async () => {
        mockList({
            open: [],
            resolved: [report({
                status: "resolved",
                resolvedBy: { id: "m", name: "Mod User" },
                resolvedAt: new Date().toISOString(),
                resolutionNote: "Replaced with the fixed version",
            })],
        });
        const user = userEvent.setup();
        withProviders(<ReportsPage />);

        expect(await screen.findByText("No open reports. All clear.")).toBeInTheDocument();
        await user.click(screen.getByRole("radio", { name: "Resolved" }));

        const card = (await screen.findByText("Midterm 2024")).closest("li")!;
        expect(within(card).getByText("Resolved")).toBeInTheDocument();
        expect(within(card).getByText(/Closed by Mod User/)).toBeInTheDocument();
        expect(within(card).getByText("Replaced with the fixed version")).toBeInTheDocument();
        expect(within(card).queryByRole("button")).not.toBeInTheDocument();
    });

    it("names a deleted reporter", async () => {
        mockList({ open: [report({ reporter: null })] });
        withProviders(<ReportsPage />);
        expect(await screen.findByText(/Reported by a deleted account/)).toBeInTheDocument();
    });
});

describe("AdminHome reports alert", () => {
    beforeEach(() => {
        server.use(
            http.get("/api/v1/admin/requests/stats", () => HttpResponse.json({ pending: 0 })),
            http.get("*/courses/unstaffed", () => HttpResponse.json([])),
        );
    });

    it("shows the open report count with a link to the Reports page", async () => {
        mockList({}, 2);
        withProviders(<AdminHome />);
        const alert = await screen.findByRole("alert");
        expect(alert).toHaveTextContent("2 open reports");
        expect(within(alert).getByRole("link", { name: "Review reports" })).toHaveAttribute("href", "/admin/reports");
    });

    it("stays hidden when nothing is open", async () => {
        mockList({}, 0);
        withProviders(<AdminHome />);
        expect(await screen.findByText("Admin Dashboard")).toBeInTheDocument();
        await waitFor(() => expect(screen.queryByText(/were reported|was reported/)).not.toBeInTheDocument());
    });
});
