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

function comment(overrides: Wire = {}): Wire {
    return {
        id: "c1",
        parent_id: null,
        body: "Is question 3 on the exam?",
        author: { id: "u2", name: "Student B" },
        is_uploader: false,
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

describe("DiscussionPanel", () => {
    beforeEach(() => {
        toast.error.mockReset();
    });

    it("shows the empty state when there are no comments", async () => {
        server.use(http.get(URL_LIST, () => HttpResponse.json([])));
        renderPanel();
        expect(await screen.findByText("No questions yet")).toBeInTheDocument();
    });

    it("renders a thread with its replies, badges and edited marker", async () => {
        server.use(http.get(URL_LIST, () => HttpResponse.json([
            comment({
                replies: [comment({
                    id: "r1", parent_id: "c1", body: "Yes, it is.",
                    author: { id: "u1", name: "Student A" }, is_uploader: true,
                    edited_at: new Date().toISOString(),
                })],
            }),
        ])));
        renderPanel();

        const question = await screen.findByRole("article", { name: "Comment by Student B" });
        expect(within(question).getByText("Is question 3 on the exam?")).toBeInTheDocument();
        const answer = screen.getByRole("article", { name: "Comment by Student A" });
        expect(within(answer).getByText("Uploader")).toBeInTheDocument();
        expect(within(answer).getByText(/edited/)).toBeInTheDocument();
        // Replies can't be replied to (one level deep)
        expect(within(question).getByRole("button", { name: "Reply" })).toBeInTheDocument();
        expect(within(answer).queryByRole("button", { name: "Reply" })).not.toBeInTheDocument();
    });

    it("only offers edit and delete where the server allows them", async () => {
        server.use(http.get(URL_LIST, () => HttpResponse.json([
            comment({ id: "mine", can_edit: true, can_delete: true, author: { id: "me", name: "Me" } }),
            comment({ id: "theirs" }),
        ])));
        renderPanel();

        const mine = await screen.findByRole("article", { name: "Comment by Me" });
        expect(within(mine).getByRole("button", { name: "Edit" })).toBeInTheDocument();
        expect(within(mine).getByRole("button", { name: "Delete" })).toBeInTheDocument();
        const theirs = screen.getByRole("article", { name: "Comment by Student B" });
        expect(within(theirs).queryByRole("button", { name: "Edit" })).not.toBeInTheDocument();
        expect(within(theirs).queryByRole("button", { name: "Delete" })).not.toBeInTheDocument();
    });

    it("shows a placeholder for a deleted comment that still has replies", async () => {
        server.use(http.get(URL_LIST, () => HttpResponse.json([
            comment({ deleted: true, body: null, author: null, replies: [comment({ id: "r1", parent_id: "c1", body: "answer" })] }),
        ])));
        renderPanel();
        expect(await screen.findByText("This comment was deleted.")).toBeInTheDocument();
        expect(screen.getByText("answer")).toBeInTheDocument();
    });

    it("posts a trimmed comment, clears the box and refetches", async () => {
        let comments: Wire[] = [];
        const posted: unknown[] = [];
        server.use(
            http.get(URL_LIST, () => HttpResponse.json(comments)),
            http.post(URL_LIST, async ({ request }) => {
                const body = await request.json() as { body: string };
                posted.push(body);
                comments = [comment({ body: body.body })];
                return HttpResponse.json(comments[0], { status: 201 });
            }),
        );
        const user = userEvent.setup();
        renderPanel();
        await screen.findByText("No questions yet");

        const box = screen.getByRole("textbox", { name: /ask a question/i });
        const post = screen.getByRole("button", { name: "Post" });
        expect(post).toBeDisabled();

        await user.type(box, "  When is the exam?  ");
        await user.click(post);

        await waitFor(() => expect(posted).toEqual([{ body: "When is the exam?" }]));
        expect(await screen.findByText("When is the exam?")).toBeInTheDocument();
        expect(box).toHaveValue("");
    });

    it("sends replies with the parent id", async () => {
        const posted: unknown[] = [];
        server.use(
            http.get(URL_LIST, () => HttpResponse.json([comment()])),
            http.post(URL_LIST, async ({ request }) => {
                posted.push(await request.json());
                return HttpResponse.json(comment({ id: "r1", parent_id: "c1" }), { status: 201 });
            }),
        );
        const user = userEvent.setup();
        renderPanel();

        await user.click(await screen.findByRole("button", { name: "Reply" }));
        await user.type(screen.getByRole("textbox", { name: "Write a reply…" }), "Yes");
        await user.click(screen.getAllByRole("button", { name: "Reply" }).at(-1)!);

        await waitFor(() => expect(posted).toEqual([{ body: "Yes", parent_id: "c1" }]));
        await waitFor(() => expect(screen.queryByRole("textbox", { name: "Write a reply…" })).not.toBeInTheDocument());
    });

    it("edits in place", async () => {
        const patched: unknown[] = [];
        server.use(
            http.get(URL_LIST, () => HttpResponse.json([comment({ can_edit: true })])),
            http.patch("/api/v1/comments/c1", async ({ request }) => {
                patched.push(await request.json());
                return HttpResponse.json(comment({ body: "Fixed typo" }));
            }),
        );
        const user = userEvent.setup();
        renderPanel();

        await user.click(await screen.findByRole("button", { name: "Edit" }));
        const editor = screen.getAllByRole("textbox").find((el) => (el as HTMLTextAreaElement).value === "Is question 3 on the exam?")!;
        await user.clear(editor);
        await user.type(editor, "Fixed typo");
        await user.click(screen.getByRole("button", { name: "Save" }));

        await waitFor(() => expect(patched).toEqual([{ body: "Fixed typo" }]));
    });

    it("asks before deleting", async () => {
        let deleted = 0;
        server.use(
            http.get(URL_LIST, () => HttpResponse.json([comment({ can_delete: true })])),
            http.delete("/api/v1/comments/c1", () => { deleted++; return new HttpResponse(null, { status: 204 }); }),
        );
        const user = userEvent.setup();
        renderPanel();

        await user.click(await screen.findByRole("button", { name: "Delete" }));
        expect(screen.getByText("Delete this comment?")).toBeInTheDocument();
        await user.click(screen.getByRole("button", { name: "Cancel" }));
        expect(deleted).toBe(0);

        await user.click(screen.getByRole("button", { name: "Delete" }));
        await user.click(screen.getByRole("button", { name: "Delete" })); // the confirm button
        await waitFor(() => expect(deleted).toBe(1));
    });

    it("keeps the draft and explains a rate limit", async () => {
        server.use(
            http.get(URL_LIST, () => HttpResponse.json([])),
            http.post(URL_LIST, () => HttpResponse.json({ detail: "Rate limit exceeded" }, { status: 429 })),
        );
        const user = userEvent.setup();
        renderPanel();
        await screen.findByText("No questions yet");

        const box = screen.getByRole("textbox", { name: /ask a question/i });
        await user.type(box, "hello");
        await user.click(screen.getByRole("button", { name: "Post" }));

        await waitFor(() => expect(toast.error).toHaveBeenCalledWith("You're posting too fast. Wait a minute and try again."));
        expect(box).toHaveValue("hello");
    });

    it("blocks posting past the length limit", async () => {
        server.use(http.get(URL_LIST, () => HttpResponse.json([])));
        renderPanel();
        await screen.findByText("No questions yet");
        const box = screen.getByRole("textbox", { name: /ask a question/i });
        const user = userEvent.setup();
        await user.click(box);
        await user.paste("x".repeat(2001));
        expect(screen.getByText("2001/2000")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Post" })).toBeDisabled();
    });

    it("offers a retry when loading fails", async () => {
        server.use(http.get(URL_LIST, () => HttpResponse.json({ detail: "boom" }, { status: 500 })));
        renderPanel();
        expect(await screen.findByText("Couldn't load the discussion.")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
    });
});
