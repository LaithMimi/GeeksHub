// Dev-only render harness for the file Discussion panel (not shipped).
import { createRoot } from "react-dom/client";
import "@/index.css";
import "@/i18n";
import i18n from "i18next";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/sonner";
import { DiscussionPanel } from "@/features/files/components/DiscussionPanel";
import { ResizableSidePanel } from "@/features/files/components/ResizableSidePanel";

const params = new URLSearchParams(location.search);
const lang = params.get("lang") ?? "en";
const state = params.get("state") ?? "full";
if (params.get("theme") === "light") document.documentElement.classList.add("light");

const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const base = { parent_id: null, is_uploader: false, is_staff: false, edited_at: null, deleted: false, can_edit: false, can_delete: false, replies: [] };
const data = [
    { ...base, id: "q1", body: "Is question 3 (AVL rotations) still in the syllabus this semester? Dr. Cohen skipped it in the lectures.", author: { id: "u2", name: "Noa Levi" }, created_at: ago(60 * 26),
      replies: [
        { ...base, id: "a1", parent_id: "q1", body: "Yes, it's in. She said in the last tutorial that rotations are fair game, just not deletion.", author: { id: "u1", name: "Yousef Haddad" }, is_uploader: true, created_at: ago(60 * 20), edited_at: ago(60 * 19) },
        { ...base, id: "a2", parent_id: "q1", body: "Confirmed in the course forum too.", author: { id: "u5", name: "Moderator Team" }, is_staff: true, created_at: ago(60 * 3) },
      ] },
    { ...base, id: "q2", body: "In 4(b), why is the answer O(n log n) and not O(n)? The loop looks linear to me.", author: { id: "me", name: "Laith Mimi" }, can_edit: true, can_delete: true, created_at: ago(45) },
    { ...base, id: "q3", body: null, author: null, deleted: true, created_at: ago(60 * 50),
      replies: [{ ...base, id: "a3", parent_id: "q3", body: "Page 2 is cut off in this scan, the full version is in the 2023 folder.", author: { id: "u7", name: "Amir Saleh" }, created_at: ago(60 * 48) }] },
    { ...base, id: "q4", body: "Does anyone have the solution for the bonus question?", author: { id: "u8", name: "Shira Ben-David" }, created_at: ago(8) },
];

const realFetch = window.fetch.bind(window);
window.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url.includes("/comments")) {
        await new Promise((r) => setTimeout(r, state === "loading" ? 1e9 : 150));
        if (state === "error") return new Response(JSON.stringify({ detail: "boom" }), { status: 500 });
        if ((init?.method ?? "GET") !== "GET") return new Response(JSON.stringify(data[1]), { status: 201, headers: { "Content-Type": "application/json" } });
        return new Response(JSON.stringify(state === "empty" ? [] : data), { headers: { "Content-Type": "application/json" } });
    }
    return realFetch(input, init);
};

await i18n.changeLanguage(lang);
document.documentElement.lang = lang;
document.documentElement.dir = lang === "en" ? "ltr" : "rtl";

const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
createRoot(document.getElementById("root")!).render(
    <QueryClientProvider client={qc}>
        <div className="h-screen bg-background flex overflow-hidden">
            <div className="flex-1 min-w-0 flex items-center justify-center text-sm text-muted-foreground" id="viewer">[PDF viewer]</div>
            <ResizableSidePanel open={params.get("closed") === null}>
                <div className="h-full flex flex-col liquid-glass-heavy">
                    <div className="px-3 py-3 border-b border-border bg-foreground/5 text-xs text-muted-foreground">[tabs header]</div>
                    <div className="flex-1 min-h-0"><DiscussionPanel fileId="f1" /></div>
                </div>
            </ResizableSidePanel>
        </div>
        <Toaster />
    </QueryClientProvider>,
);
