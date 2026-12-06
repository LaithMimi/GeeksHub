import { render, screen, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { http, HttpResponse } from "msw";
import { afterEach, describe, it, expect } from "vitest";
import i18n from "@/i18n";
import { server } from "@/test/mocks/server";
import CourseShell from "../CourseShell";

function renderShell() {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(
        <QueryClientProvider client={qc}>
            <MemoryRouter initialEntries={["/courses/c1/materials"]}>
                <Routes><Route path="/courses/:courseId/*" element={<CourseShell />} /></Routes>
            </MemoryRouter>
        </QueryClientProvider>,
    );
}

const course = (over: Record<string, unknown> = {}) => ({
    id: "c1", code: "SE202", name: "Data Structures", name_he: "מבני נתונים", name_ar: null,
    major_id: "m1", year_id: 2, semester: 1, ...over,
});

describe("CourseShell course name", () => {
    afterEach(async () => { await act(() => i18n.changeLanguage("en")); });

    it("shows the Hebrew name in Hebrew", async () => {
        server.use(http.get("/api/v1/courses/c1", () => HttpResponse.json(course())));
        await act(() => i18n.changeLanguage("he"));
        renderShell();
        expect(await screen.findByRole("heading", { name: "מבני נתונים" })).toBeInTheDocument();
    });

    it("falls back to English when there's no Arabic name", async () => {
        server.use(http.get("/api/v1/courses/c1", () => HttpResponse.json(course())));
        await act(() => i18n.changeLanguage("ar"));
        renderShell();
        expect(await screen.findByRole("heading", { name: "Data Structures" })).toBeInTheDocument();
    });
});
