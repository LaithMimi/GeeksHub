import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { http, HttpResponse } from "msw";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { server } from "@/test/mocks/server";
import { DiscussionPanel } from "../DiscussionPanel";

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

const FILE = "f1";
const URL_LIST = `/api/v1/files/${FILE}/comments`;

type Wire = Record<string, unknown>;

function post(overrides: Wire = {}): Wire {
    return {
        id: "q1",
        parent_id: null,
        body: "Is question 3 on the exam?",
        author: { id: "u2", name: "Student B" },
        is_uploader: false,
        is_staff: false,
        created_at: new Date().toISOString(),
        edited_at: null,
        deleted: false,
        can_edit: false,
        can_delete: false,
        replies: [],
        ...overrides,
    };
}

function renderPanel() {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    return render(
        <QueryClientProvider client={qc}>
            <DiscussionPanel fileId={FILE} />
        </QueryClientProvider>,
    );
}

const askBox = () => screen.getByRole("textbox", { name: "Ask about this file…" });

describe("DiscussionPanel", () => {
    beforeEach(() => {
        toast.error.mockReset();
    });

    it("teaches what to ask when there are no questions", async () => {
        server.use(http.get(URL_LIST, () => HttpResponse.json([])));
        renderPanel();
        expect(await screen.findByText("No questions yet")).toBeInTheDocument();
        expect(screen.queryByRole("radiogroup")).not.toBeInTheDocument();
    });

    it("lists newest questions first, with answers, status and role chips", async () => {
        const old = new Date(Date.now() - 86_400_000).toISOString();
        server.use(http.get(URL_LIST, () => HttpResponse.json([
            post({
                id: "q-old", created_at: old,
                replies: [
                    post({ id: "a1", parent_id: "q-old", body: "Yes, it is.", author: { id: "u1", name: "Student A" }, is_uploader: true, edited_at: old }),
                    post({ id: "a2", parent_id: "q-old", body: "Confirmed.", author: { id: "m", name: "Mod User" }, is_staff: true }),
                ],
            }),
            post({ id: "q-new", body: "Newer question", author: { id: "u3", name: "Student C" } }),
        ])));
        renderPanel();

        const questions = await screen.findAllByRole("article", { name: /^Question from/ });
        expect(questions.map((q) => q.getAttribute("aria-label"))).toEqual([
            "Question from Student C",
            "Question from Student B",
        ]);

        const uploaderAnswer = screen.getByRole("article", { name: "Answer from Student A" });
        expect(within(uploaderAnswer).getByText("Uploader")).toBeInTheDocument();
        expect(within(uploaderAnswer).getByText(/edited/)).toBeInTheDocument();
        expect(within(screen.getByRole("article", { name: "Answer from Mod User" })).getByText("Staff")).toBeInTheDocument();

        expect(screen.getAllByText("Answered")).toHaveLength(1);
        expect(screen.getAllByText("Unanswered").length).toBeGreaterThan(0);
    });

    it("filters to unanswered questions", async () => {
        server.use(http.get(URL_LIST, () => HttpResponse.json([
            post({ id: "q1", body: "answered one", replies: [post({ id: "a1", parent_id: "q1", body: "ans" })] }),
            post({ id: "q2", body: "open one" }),
        ])));
        const user = userEvent.setup();
        renderPanel();
        await screen.findByText("answered one");

        const unanswered = screen.getByRole("radio", { name: /Unanswered/ });
        expect(unanswered).toHaveTextContent("1");
        await user.click(unanswered);

        expect(unanswered).toHaveAttribute("aria-checked", "true");
        expect(screen.queryByText("answered one")).not.toBeInTheDocument();
        expect(screen.getByText("open one")).toBeInTheDocument();
    });

    it("says so when every question has an answer", async () => {
        server.use(http.get(URL_LIST, () => HttpResponse.json([
            post({ replies: [post({ id: "a1", parent_id: "q1", body: "ans" })] }),
        ])));
        const user = userEvent.setup();
        renderPanel();
        await user.click(await screen.findByRole("radio", { name: /Unanswered/ }));
        expect(screen.getByText("Every question here has an answer.")).toBeInTheDocument();
    });

    it("only offers edit and delete where the server allows them", async () => {
        server.use(http.get(URL_LIST, () => HttpResponse.json([
            post({ id: "mine", can_edit: true, can_delete: true, author: { id: "me", name: "Me" } }),
            post({ id: "theirs" }),
        ])));
        const user = userEvent.setup();
        renderPanel();

        const mine = await screen.findByRole("article", { name: "Question from Me" });
        const theirs = screen.getByRole("article", { name: "Question from Student B" });
        expect(within(theirs).queryByRole("button", { name: "More actions" })).not.toBeInTheDocument();

        await user.click(within(mine).getByRole("button", { name: "More actions" }));
        expect(await screen.findByRole("menuitem", { name: "Edit" })).toBeInTheDocument();
        expect(screen.getByRole("menuitem", { name: "Delete" })).toBeInTheDocument();
    });

    it("shows a placeholder for a deleted question that still has answers", async () => {
        server.use(http.get(URL_LIST, () => HttpResponse.json([
            post({ deleted: true, body: null, author: null, replies: [post({ id: "a1", parent_id: "q1", body: "answer" })] }),
        ])));
        renderPanel();
        expect(await screen.findByText("This question was deleted.")).toBeInTheDocument();
        expect(screen.getByText("answer")).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "Answer" })).not.toBeInTheDocument();
    });

    it("asks a trimmed question, clears the box and refetches", async () => {
        let list: Wire[] = [];
        const posted: unknown[] = [];
        server.use(
            http.get(URL_LIST, () => HttpResponse.json(list)),
            http.post(URL_LIST, async ({ request }) => {
                const body = await request.json() as { body: string };
                posted.push(body);
                list = [post({ body: body.body })];
                return HttpResponse.json(list[0], { status: 201 });
            }),
        );
        const user = userEvent.setup();
        renderPanel();
        await screen.findByText("No questions yet");

        await user.type(askBox(), "  When is the exam?  ");
        await user.click(screen.getByRole("button", { name: "Ask" }));

        await waitFor(() => expect(posted).toEqual([{ body: "When is the exam?" }]));
        expect(await screen.findByText("When is the exam?")).toBeInTheDocument();
        expect(askBox()).toHaveValue("");
    });

    it("submits with Ctrl+Enter and clears with Escape", async () => {
        const posted: unknown[] = [];
        server.use(
            http.get(URL_LIST, () => HttpResponse.json([])),
            http.post(URL_LIST, async ({ request }) => {
                posted.push(await request.json());
                return HttpResponse.json(post(), { status: 201 });
            }),
        );
        const user = userEvent.setup();
        renderPanel();
        await screen.findByText("No questions yet");

        await user.type(askBox(), "draft");
        await user.keyboard("{Escape}");
        expect(askBox()).toHaveValue("");

        await user.type(askBox(), "real question");
        await user.keyboard("{Control>}{Enter}{/Control}");
        await waitFor(() => expect(posted).toEqual([{ body: "real question" }]));
    });

    it("sends answers with the question id", async () => {
        const posted: unknown[] = [];
        server.use(
            http.get(URL_LIST, () => HttpResponse.json([post()])),
            http.post(URL_LIST, async ({ request }) => {
                posted.push(await request.json());
                return HttpResponse.json(post({ id: "a1", parent_id: "q1" }), { status: 201 });
            }),
        );
        const user = userEvent.setup();
        renderPanel();

        await user.click(await screen.findByRole("button", { name: "Answer" }));
        await user.type(screen.getByRole("textbox", { name: "Write an answer…" }), "Yes");
        await user.click(screen.getByRole("button", { name: "Answer" }));

        await waitFor(() => expect(posted).toEqual([{ body: "Yes", parent_id: "q1" }]));
        await waitFor(() => expect(screen.queryByRole("textbox", { name: "Write an answer…" })).not.toBeInTheDocument());
    });

    it("edits in place", async () => {
        const patched: unknown[] = [];
        server.use(
            http.get(URL_LIST, () => HttpResponse.json([post({ can_edit: true })])),
            http.patch("/api/v1/comments/q1", async ({ request }) => {
                patched.push(await request.json());
                return HttpResponse.json(post({ body: "Fixed typo" }));
            }),
        );
        const user = userEvent.setup();
        renderPanel();

        await user.click(await screen.findByRole("button", { name: "More actions" }));
        await user.click(await screen.findByRole("menuitem", { name: "Edit" }));
        const editor = await screen.findByDisplayValue("Is question 3 on the exam?");
        await user.clear(editor);
        await user.type(editor, "Fixed typo");
        await user.click(screen.getByRole("button", { name: "Save" }));

        await waitFor(() => expect(patched).toEqual([{ body: "Fixed typo" }]));
    });

    it("asks before deleting", async () => {
        let deleted = 0;
        server.use(
            http.get(URL_LIST, () => HttpResponse.json([post({ can_delete: true })])),
            http.delete("/api/v1/comments/q1", () => { deleted++; return new HttpResponse(null, { status: 204 }); }),
        );
        const user = userEvent.setup();
        renderPanel();

        const openDelete = async () => {
            await user.click(await screen.findByRole("button", { name: "More actions" }));
            await user.click(await screen.findByRole("menuitem", { name: "Delete" }));
            return screen.findByRole("alert");
        };

        let confirm = await openDelete();
        expect(confirm).toHaveTextContent("Delete this question?");
        await user.click(within(confirm).getByRole("button", { name: "Cancel" }));
        expect(deleted).toBe(0);

        confirm = await openDelete();
        await user.click(within(confirm).getByRole("button", { name: "Delete" }));
        await waitFor(() => expect(deleted).toBe(1));
    });

    it("locks the draft while a post is sending, so success can't wipe newer typing", async () => {
        let release!: () => void;
        const gate = new Promise<void>((r) => { release = r; });
        server.use(
            http.get(URL_LIST, () => HttpResponse.json([])),
            http.post(URL_LIST, async () => {
                await gate;
                return HttpResponse.json(post(), { status: 201 });
            }),
        );
        const user = userEvent.setup();
        renderPanel();
        await screen.findByText("No questions yet");

        await user.type(askBox(), "first question");
        await user.click(screen.getByRole("button", { name: "Ask" }));

        await waitFor(() => expect(askBox()).toHaveAttribute("readonly"));
        await user.type(askBox(), " extra");
        await user.keyboard("{Escape}");
        expect(askBox()).toHaveValue("first question");
        expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();

        release();
        await waitFor(() => expect(askBox()).toHaveValue(""));
        expect(askBox()).not.toHaveAttribute("readonly");
    });

    it("keeps an answer box open until its post finishes", async () => {
        let release!: () => void;
        const gate = new Promise<void>((r) => { release = r; });
        server.use(
            http.get(URL_LIST, () => HttpResponse.json([post()])),
            http.post(URL_LIST, async () => {
                await gate;
                return HttpResponse.json(post({ id: "a1", parent_id: "q1" }), { status: 201 });
            }),
        );
        const user = userEvent.setup();
        renderPanel();

        await user.click(await screen.findByRole("button", { name: "Answer" }));
        const box = screen.getByRole("textbox", { name: "Write an answer…" });
        await user.type(box, "Yes");
        await user.click(screen.getByRole("button", { name: "Answer" }));

        await waitFor(() => expect(box).toHaveAttribute("readonly"));
        const article = box.closest("li")!;
        expect(within(article).getByRole("button", { name: "Cancel" })).toBeDisabled();
        await user.keyboard("{Escape}");
        expect(screen.getByRole("textbox", { name: "Write an answer…" })).toBeInTheDocument();

        release();
        await waitFor(() => expect(screen.queryByRole("textbox", { name: "Write an answer…" })).not.toBeInTheDocument());
    });

    it("keeps the draft and explains a rate limit", async () => {
        server.use(
            http.get(URL_LIST, () => HttpResponse.json([])),
            http.post(URL_LIST, () => HttpResponse.json({ detail: "Rate limit exceeded" }, { status: 429 })),
        );
        const user = userEvent.setup();
        renderPanel();
        await screen.findByText("No questions yet");

        await user.type(askBox(), "hello");
        await user.click(screen.getByRole("button", { name: "Ask" }));

        await waitFor(() => expect(toast.error).toHaveBeenCalledWith("You're posting too fast. Wait a minute and try again."));
        expect(askBox()).toHaveValue("hello");
    });

    it("blocks posting past the length limit", async () => {
        server.use(http.get(URL_LIST, () => HttpResponse.json([])));
        const user = userEvent.setup();
        renderPanel();
        await screen.findByText("No questions yet");
        await user.click(askBox());
        await user.paste("x".repeat(2001));
        expect(screen.getByText("2001/2000")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Ask" })).toBeDisabled();
    });

    it("shows skeletons while loading and a retry on failure", async () => {
        server.use(http.get(URL_LIST, () => HttpResponse.json({ detail: "boom" }, { status: 500 })));
        renderPanel();
        expect(screen.getByRole("status", { name: "Loading questions" })).toBeInTheDocument();
        expect(await screen.findByText("Couldn't load the questions.")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
    });
});
