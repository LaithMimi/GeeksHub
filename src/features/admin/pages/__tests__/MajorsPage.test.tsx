import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { http, HttpResponse } from "msw";
import { describe, it, expect, vi } from "vitest";
import { server } from "@/test/mocks/server";
import MajorsPage from "../MajorsPage";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

function renderPage() {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    return render(
        <QueryClientProvider client={qc}>
            <MemoryRouter><MajorsPage /></MemoryRouter>
        </QueryClientProvider>,
    );
}

const MAJOR = { id: "m1", name: "Software Engineering", name_he: "הנדסת תוכנה", name_ar: null, slug: "se", course_count: 3 };

describe("MajorsPage translations", () => {
    it("shows stored translations under the English name and finds majors by them", async () => {
        server.use(http.get("/api/v1/directory/majors", () => HttpResponse.json([
            MAJOR, { id: "m2", name: "Physics", name_he: null, name_ar: null, slug: "ph", course_count: 0 },
        ])));
        renderPage();
        expect(await screen.findByText("הנדסת תוכנה")).toBeInTheDocument();

        await userEvent.setup().type(screen.getByRole("textbox"), "תוכנה");
        expect(screen.getByText("Software Engineering")).toBeInTheDocument();
        expect(screen.queryByText("Physics")).not.toBeInTheDocument();
    });

    it("creates a major with translations, blank ones sent as null", async () => {
        server.use(http.get("/api/v1/directory/majors", () => HttpResponse.json([])));
        let body: unknown;
        server.use(http.post("/api/v1/directory/majors", async ({ request }) => {
            body = await request.json();
            return HttpResponse.json({ id: "m9", name: "Physics", slug: "ph" }, { status: 201 });
        }));
        renderPage();
        const user = userEvent.setup();
        await user.click(await screen.findByRole("button", { name: "New Major" }));
        const dialog = await screen.findByRole("dialog");
        await user.type(within(dialog).getByLabelText("English name"), "Physics");
        await user.type(within(dialog).getByLabelText("Hebrew name"), " פיזיקה ");
        await user.click(within(dialog).getByRole("button", { name: "Create" }));

        await waitFor(() => expect(body).toEqual({ name: "Physics", nameHe: "פיזיקה", nameAr: null }));
    });

    it("renames and clears a translation", async () => {
        server.use(http.get("/api/v1/directory/majors", () => HttpResponse.json([MAJOR])));
        let body: unknown;
        server.use(http.put("/api/v1/directory/majors/m1", async ({ request }) => {
            body = await request.json();
            return HttpResponse.json({ ...MAJOR });
        }));
        renderPage();
        const user = userEvent.setup();
        await user.click(await screen.findByRole("button", { name: "Rename Software Engineering" }));
        const dialog = await screen.findByRole("dialog");
        const he = within(dialog).getByLabelText("Hebrew name");
        expect(he).toHaveValue("הנדסת תוכנה");
        await user.clear(he);
        await user.click(within(dialog).getByRole("button", { name: "Save" }));

        await waitFor(() => expect(body).toEqual({ name: "Software Engineering", nameHe: null, nameAr: null }));
    });
});
