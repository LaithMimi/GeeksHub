import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { http, HttpResponse } from "msw";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { server } from "@/test/mocks/server";
import { ReportFileDialog } from "../ReportFileDialog";

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

const URL_REPORT = "/api/v1/files/f1/report";

function renderDialog(trigger?: "icon" | "text") {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    return render(
        <QueryClientProvider client={qc}>
            <ReportFileDialog fileId="f1" fileTitle="Midterm 2024" trigger={trigger} />
        </QueryClientProvider>,
    );
}

async function openDialog(user: ReturnType<typeof userEvent.setup>) {
    await user.click(screen.getByRole("button", { name: "Report a problem" }));
    return screen.findByRole("dialog");
}

const sendButton = () => screen.getByRole("button", { name: "Send report" });

describe("ReportFileDialog", () => {
    beforeEach(() => {
        toast.success.mockReset();
        toast.info.mockReset();
    });

    it("sends the chosen reason and closes with a thank-you", async () => {
        let body: unknown;
        server.use(http.post(URL_REPORT, async ({ request }) => {
            body = await request.json();
            return HttpResponse.json({ id: "r1", status: "open" }, { status: 201 });
        }));
        const user = userEvent.setup();
        renderDialog();
        const dialog = await openDialog(user);
        expect(dialog).toHaveTextContent('"Midterm 2024"');

        expect(sendButton()).toBeDisabled(); // no reason yet
        await user.click(screen.getByRole("radio", { name: /Outdated/ }));
        expect(screen.getByRole("radio", { name: /Outdated/ })).toHaveAttribute("aria-checked", "true");
        await user.click(sendButton());

        await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Thanks, the team will take a look."));
        expect(body).toEqual({ reason: "outdated" });
        await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    });

    it("needs details when the reason is 'something else', and trims them", async () => {
        let body: unknown;
        server.use(http.post(URL_REPORT, async ({ request }) => {
            body = await request.json();
            return HttpResponse.json({ id: "r1", status: "open" }, { status: 201 });
        }));
        const user = userEvent.setup();
        renderDialog();
        await openDialog(user);

        await user.click(screen.getByRole("radio", { name: /Something else/ }));
        expect(screen.getByText("Add a few words so the team knows what to look for.")).toBeInTheDocument();
        expect(sendButton()).toBeDisabled();
        await user.type(screen.getByRole("textbox", { name: /Details/ }), "   ");
        expect(sendButton()).toBeDisabled(); // whitespace doesn't count
        await user.type(screen.getByRole("textbox", { name: /Details/ }), "Pages 4-9 are blank  ");
        await user.click(sendButton());

        await waitFor(() => expect(body).toEqual({ reason: "other", details: "Pages 4-9 are blank" }));
    });

    it("treats a second report as already reported", async () => {
        server.use(http.post(URL_REPORT, () =>
            HttpResponse.json({ detail: "You already have an open report on this file." }, { status: 409 })));
        const user = userEvent.setup();
        renderDialog();
        await openDialog(user);
        await user.click(screen.getByRole("radio", { name: /Wrong content/ }));
        await user.click(sendButton());

        await waitFor(() => expect(toast.info).toHaveBeenCalledWith(
            "You already reported this file. The team will get to it."));
        await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    });

    it("keeps the dialog open with an inline error when rate limited", async () => {
        server.use(http.post(URL_REPORT, () => HttpResponse.json({ detail: "slow down" }, { status: 429 })));
        const user = userEvent.setup();
        renderDialog();
        await openDialog(user);
        await user.click(screen.getByRole("radio", { name: /Duplicate/ }));
        await user.click(sendButton());

        expect(await screen.findByRole("alert")).toHaveTextContent("You've sent a lot of reports.");
        expect(screen.getByRole("dialog")).toBeInTheDocument();
        expect(toast.success).not.toHaveBeenCalled();
    });

    it("moves between reasons with the arrow keys", async () => {
        const user = userEvent.setup();
        renderDialog();
        await openDialog(user);
        const first = screen.getByRole("radio", { name: /Wrong content/ });
        first.focus();
        await user.keyboard("{ArrowDown}");
        expect(screen.getByRole("radio", { name: /Outdated/ })).toHaveFocus();
        expect(screen.getByRole("radio", { name: /Outdated/ })).toHaveAttribute("aria-checked", "true");
        await user.keyboard("{End}");
        expect(screen.getByRole("radio", { name: /Something else/ })).toHaveFocus();
        await user.keyboard("{ArrowDown}"); // wraps
        expect(first).toHaveFocus();
    });

    it("renders a text trigger for screens without a toolbar", async () => {
        renderDialog("text");
        expect(screen.getByRole("button", { name: "Report a problem" })).toHaveTextContent("Report a problem");
    });
});
