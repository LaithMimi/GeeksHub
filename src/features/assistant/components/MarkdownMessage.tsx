import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

// Styles for each markdown element. Raw HTML in the reply is not rendered
// (react-markdown's default), so model output can't inject markup.
// Logical spacing (ps-/ms-) keeps lists and quotes correct in RTL.
const components: Components = {
    p: ({ children }) => <p className="leading-relaxed [&:not(:first-child)]:mt-2">{children}</p>,
    strong: ({ children }) => <strong className="font-semibold">{children}</strong>,
    ul: ({ children }) => <ul className="list-disc ps-5 mt-2 space-y-1">{children}</ul>,
    // `start` keeps "3. 4. 5." numbering; `id` on li is a footnote's link target.
    ol: ({ children, start }) => <ol start={start} className="list-decimal ps-5 mt-2 space-y-1">{children}</ol>,
    li: ({ children, id }) => <li id={id} className="leading-relaxed">{children}</li>,
    h1: ({ children }) => <h3 className="font-semibold text-base mt-3 mb-1">{children}</h3>,
    h2: ({ children }) => <h3 className="font-semibold text-base mt-3 mb-1">{children}</h3>,
    h3: ({ children }) => <h4 className="font-semibold mt-3 mb-1">{children}</h4>,
    h4: ({ children }) => <h4 className="font-semibold mt-3 mb-1">{children}</h4>,
    // In-page links (footnotes and their back-references) stay in this tab;
    // The `id` / aria attributes remark-gfm adds for them are kept.
    a: ({ children, href, id, "aria-describedby": describedBy, "aria-label": label }) => {
        const inPage = href?.startsWith("#") ?? false;
        return (
            <a
                id={id}
                aria-describedby={describedBy}
                aria-label={label}
                href={href}
                target={inPage ? undefined : "_blank"}
                rel={inPage ? undefined : "noopener noreferrer"}
                className="text-blue-400 underline underline-offset-2 hover:text-blue-300"
            >
                {children}
            </a>
        );
    },
    blockquote: ({ children }) => (
        <blockquote className="border-s-2 border-foreground/20 ps-3 mt-2 text-muted-foreground">{children}</blockquote>
    ),
    // Code is always LTR, even inside a Hebrew/Arabic reply.
    pre: ({ children }) => (
        <pre dir="ltr" className="mt-2 overflow-x-auto rounded-lg bg-foreground/10 p-3 text-[13px] leading-snug [&>code]:bg-transparent [&>code]:p-0">
            {children}
        </pre>
    ),
    code: ({ children, className }) => (
        <code dir="ltr" className={`rounded bg-foreground/10 px-1 py-0.5 font-mono text-[0.9em] ${className ?? ""}`}>
            {children}
        </code>
    ),
    table: ({ children }) => (
        <div className="mt-2 overflow-x-auto">
            <table className="w-full border-collapse text-[13px]">{children}</table>
        </div>
    ),
    th: ({ children }) => <th className="border border-foreground/15 px-2 py-1 text-start font-semibold">{children}</th>,
    td: ({ children }) => <td className="border border-foreground/15 px-2 py-1 align-top">{children}</td>,
    hr: () => <hr className="my-3 border-foreground/15" />,
};

/** Renders an AI reply's markdown (GFM: lists, code blocks, tables, links). */
export function MarkdownMessage({ content }: { content: string }) {
    return (
        <div dir="auto" className="break-words">
            <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
                {content}
            </ReactMarkdown>
        </div>
    );
}
