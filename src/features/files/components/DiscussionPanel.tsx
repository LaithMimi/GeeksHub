/**
 * Q&A tab of a file: students ask about this file, anyone can answer.
 *
 * Top-level comments are questions (newest first), their replies are answers
 * (oldest first). Answers from the uploader or staff are highlighted, since
 * they are the ones students trust most. The server decides what each viewer
 * may do (canEdit / canDelete) and what is shown (a deleted question stays as
 * a placeholder only while it has answers); every change refetches.
 *
 * Render with key={fileId}: drafts and open editors belong to one file.
 */
import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { CheckCircle2, CircleHelp, Loader2, MessageSquarePlus, MoreHorizontal, Pencil, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { ApiError } from "@/lib/apiClient";
import { safeDistanceToNow, safeFormat, useDateLocale } from "@/i18n/dateLocale";
import { COMMENT_MAX_LENGTH, type FileComment } from "@/features/files/api/commentService";
import { useCommentMutations, useComments } from "@/features/files/hooks/useComments";

type Filter = "all" | "unanswered";

const isUnanswered = (q: FileComment) => !q.deleted && q.replies.length === 0;

interface DiscussionPanelProps {
    fileId: string;
}

export function DiscussionPanel({ fileId }: DiscussionPanelProps) {
    const { t } = useTranslation();
    const { data, isLoading, isError, refetch } = useComments(fileId);
    const { create } = useCommentMutations(fileId);
    const [filter, setFilter] = useState<Filter>("all");

    const questions = useMemo(() => [...(data ?? [])].reverse(), [data]);
    const unansweredCount = questions.filter(isUnanswered).length;
    const shown = filter === "unanswered" ? questions.filter(isUnanswered) : questions;

    return (
        <div className="flex h-full flex-col min-h-0">
            <div className="shrink-0 space-y-3 border-b border-border p-3">
                <Composer
                    compact
                    placeholder={t("discussion.askPlaceholder")}
                    submitLabel={t("discussion.ask")}
                    pending={create.isPending}
                    onSubmit={(body) => create.mutateAsync({ body })}
                />
                {questions.length > 0 && (
                    <FilterBar
                        filter={filter}
                        onChange={setFilter}
                        total={questions.length}
                        unanswered={unansweredCount}
                    />
                )}
            </div>

            <div className="flex-1 overflow-y-auto min-h-0">
                {isLoading && <ListSkeleton label={t("discussion.loading")} />}

                {isError && (
                    <div className="flex flex-col items-center gap-3 px-6 py-10 text-center">
                        <p className="text-sm text-muted-foreground">{t("discussion.loadError")}</p>
                        <Button variant="outline" size="sm" onClick={() => refetch()}>{t("discussion.retry")}</Button>
                    </div>
                )}

                {data && questions.length === 0 && (
                    <div className="px-6 py-10 text-center">
                        <MessageSquarePlus className="mx-auto mb-3 h-6 w-6 text-muted-foreground/70" aria-hidden />
                        <p className="text-sm font-medium text-foreground">{t("discussion.emptyTitle")}</p>
                        <p className="mx-auto mt-1.5 max-w-[34ch] text-xs leading-relaxed text-muted-foreground">
                            {t("discussion.emptyDesc")}
                        </p>
                    </div>
                )}

                {data && questions.length > 0 && shown.length === 0 && (
                    <p className="px-6 py-10 text-center text-sm text-muted-foreground">{t("discussion.emptyUnanswered")}</p>
                )}

                {shown.length > 0 && (
                    <ul className="divide-y divide-border/70">
                        {shown.map((q) => (
                            <li key={q.id}><Question fileId={fileId} question={q} /></li>
                        ))}
                    </ul>
                )}
            </div>
        </div>
    );
}

function FilterBar({ filter, onChange, total, unanswered }: {
    filter: Filter;
    onChange: (f: Filter) => void;
    total: number;
    unanswered: number;
}) {
    const { t } = useTranslation();
    const options: { value: Filter; label: string; count: number }[] = [
        { value: "all", label: t("discussion.filterAll"), count: total },
        { value: "unanswered", label: t("discussion.filterUnanswered"), count: unanswered },
    ];
    return (
        <div role="radiogroup" aria-label={t("discussion.filterLabel")} className="flex gap-1">
            {options.map((o) => {
                const active = filter === o.value;
                return (
                    <button
                        key={o.value}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => onChange(o.value)}
                        className={cn(
                            "inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-colors duration-150",
                            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60",
                            active
                                ? "bg-foreground/10 text-foreground"
                                : "text-muted-foreground hover:bg-foreground/5 hover:text-foreground",
                        )}
                    >
                        {o.label}
                        <span className={cn("tabular-nums", active ? "text-foreground/70" : "text-muted-foreground")}>{o.count}</span>
                    </button>
                );
            })}
        </div>
    );
}

function Question({ fileId, question }: { fileId: string; question: FileComment }) {
    const { t } = useTranslation();
    const { create } = useCommentMutations(fileId);
    const [answering, setAnswering] = useState(false);
    const answerCount = question.replies.length;

    return (
        <div className="px-3 py-4">
            <Post fileId={fileId} post={question} kind="question" />

            <div className="mt-2.5 flex items-center gap-3 ps-9 text-xs">
                {answerCount > 0 ? (
                    <span className="inline-flex items-center gap-1 text-emerald-400 [.light_&]:text-emerald-700">
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />
                        {t("discussion.answered")}
                        <span className="tabular-nums opacity-80">· {answerCount}</span>
                    </span>
                ) : (
                    <span className="inline-flex items-center gap-1 text-amber-400 [.light_&]:text-amber-700">
                        <CircleHelp className="h-3.5 w-3.5" aria-hidden />
                        {t("discussion.unanswered")}
                    </span>
                )}
                {!question.deleted && !answering && (
                    <button
                        type="button"
                        onClick={() => setAnswering(true)}
                        className="ms-auto rounded-md px-2 py-1 font-medium text-primary-ink transition-colors duration-150 hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
                    >
                        {t("discussion.answer")}
                    </button>
                )}
            </div>

            {(answerCount > 0 || answering) && (
                <ol className="mt-3 space-y-2 ps-9">
                    {question.replies.map((a) => (
                        <li key={a.id}><Post fileId={fileId} post={a} kind="answer" /></li>
                    ))}
                    {answering && (
                        <li>
                            <Composer
                                autoFocus
                                placeholder={t("discussion.answerPlaceholder")}
                                submitLabel={t("discussion.answer")}
                                pending={create.isPending}
                                onCancel={() => setAnswering(false)}
                                onSubmit={async (body) => {
                                    await create.mutateAsync({ body, parentId: question.id });
                                    setAnswering(false);
                                }}
                            />
                        </li>
                    )}
                </ol>
            )}
        </div>
    );
}

/** One question or answer: author line, body, and the author/staff actions. */
function Post({ fileId, post, kind }: { fileId: string; post: FileComment; kind: "question" | "answer" }) {
    const { t } = useTranslation();
    const dateLocale = useDateLocale();
    const { update, remove } = useCommentMutations(fileId);
    const [editing, setEditing] = useState(false);
    const [confirmingDelete, setConfirmingDelete] = useState(false);
    const isAnswer = kind === "answer";
    const trusted = post.isUploader || post.isStaff;

    if (post.deleted) {
        return (
            <div className="flex items-center gap-2.5">
                <span className="h-7 w-7 shrink-0 rounded-full border border-dashed border-border" aria-hidden />
                <p className="text-sm italic text-muted-foreground">{t("discussion.questionDeleted")}</p>
            </div>
        );
    }

    const name = post.author?.name ?? t("discussion.formerUser");
    const handleDelete = async () => {
        try {
            await remove.mutateAsync(post.id);
        } catch (err) {
            toast.error(errorMessage(err, t));
            setConfirmingDelete(false);
        }
    };

    return (
        <article
            aria-label={t(isAnswer ? "discussion.answerBy" : "discussion.questionBy", { name })}
            className={cn(
                "flex gap-2.5",
                isAnswer && trusted && "rounded-lg border border-primary/20 bg-primary/[0.06] p-2.5",
            )}
        >
            <Avatar name={name} trusted={trusted} small={isAnswer} />

            <div className="min-w-0 flex-1">
                <header className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs">
                    <span className="min-w-0 break-words font-semibold text-foreground">{name}</span>
                    {post.isStaff && <RoleChip label={t("discussion.staff")} />}
                    {post.isUploader && <RoleChip label={t("discussion.uploader")} />}
                    <time
                        dateTime={post.createdAt}
                        title={safeFormat(post.createdAt, "PPpp", dateLocale)}
                        className="shrink-0 whitespace-nowrap text-muted-foreground"
                    >
                        {safeDistanceToNow(post.createdAt, dateLocale)}
                        {post.editedAt && ` · ${t("discussion.edited")}`}
                    </time>
                </header>

                {editing ? (
                    <div className="mt-2">
                        <Composer
                            autoFocus
                            initialValue={post.body ?? ""}
                            submitLabel={t("discussion.save")}
                            pending={update.isPending}
                            onCancel={() => setEditing(false)}
                            onSubmit={async (body) => {
                                await update.mutateAsync({ id: post.id, body });
                                setEditing(false);
                            }}
                        />
                    </div>
                ) : (
                    <p
                        dir="auto"
                        className={cn(
                            "mt-1 whitespace-pre-wrap break-words leading-relaxed",
                            isAnswer ? "text-[13px] text-foreground/85" : "text-sm text-foreground",
                        )}
                    >
                        {post.body}
                    </p>
                )}

                {confirmingDelete && (
                    <div role="alert" className="mt-2 flex flex-wrap items-center gap-2 rounded-md bg-destructive/10 px-2.5 py-1.5 text-xs">
                        <span className="me-auto text-foreground/90">
                            {t(isAnswer ? "discussion.confirmDeleteAnswer" : "discussion.confirmDeleteQuestion")}
                        </span>
                        <Button variant="ghost" size="sm" className="h-6 px-2 text-xs" onClick={() => setConfirmingDelete(false)}>
                            {t("discussion.cancel")}
                        </Button>
                        <Button variant="destructive" size="sm" className="h-6 px-2 text-xs" disabled={remove.isPending} onClick={handleDelete}>
                            {remove.isPending && <Loader2 className="h-3 w-3 animate-spin" aria-hidden />}
                            {t("discussion.confirmYes")}
                        </Button>
                    </div>
                )}
            </div>

            {(post.canEdit || post.canDelete) && !editing && !confirmingDelete && (
                <PostMenu
                    canEdit={post.canEdit}
                    canDelete={post.canDelete}
                    onEdit={() => setEditing(true)}
                    onDelete={() => setConfirmingDelete(true)}
                />
            )}
        </article>
    );
}

function PostMenu({ canEdit, canDelete, onEdit, onDelete }: {
    canEdit: boolean;
    canDelete: boolean;
    onEdit: () => void;
    onDelete: () => void;
}) {
    const { t } = useTranslation();
    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <button
                    type="button"
                    aria-label={t("discussion.moreActions")}
                    className="-mt-1 -me-1 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors duration-150 hover:bg-foreground/5 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
                >
                    <MoreHorizontal className="h-4 w-4" />
                </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-[9rem]">
                {canEdit && (
                    <DropdownMenuItem onSelect={onEdit}>
                        <Pencil className="h-3.5 w-3.5" aria-hidden />{t("discussion.edit")}
                    </DropdownMenuItem>
                )}
                {canDelete && (
                    <DropdownMenuItem onSelect={onDelete} className="text-destructive-ink focus:text-destructive-ink">
                        <Trash2 className="h-3.5 w-3.5" aria-hidden />{t("discussion.delete")}
                    </DropdownMenuItem>
                )}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

function RoleChip({ label }: { label: string }) {
    return (
        <span className="shrink-0 rounded-full bg-primary/15 px-1.5 py-px text-xs font-semibold text-primary-ink">
            {label}
        </span>
    );
}

function Avatar({ name, trusted, small }: { name: string; trusted: boolean; small?: boolean }) {
    const initials = name
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((w) => Array.from(w)[0])
        .join("")
        .toUpperCase();
    return (
        <span
            aria-hidden
            className={cn(
                "inline-flex shrink-0 select-none items-center justify-center rounded-full font-semibold",
                small ? "h-6 w-6 text-xs" : "h-7 w-7 text-xs",
                trusted ? "bg-primary/20 text-primary-ink" : "bg-foreground/10 text-foreground/70",
            )}
        >
            {initials}
        </span>
    );
}

function ListSkeleton({ label }: { label: string }) {
    return (
        <div role="status" aria-label={label} className="divide-y divide-border/70">
            {[0, 1, 2].map((i) => (
                <div key={i} className="flex gap-2.5 px-3 py-4">
                    <Skeleton className="h-7 w-7 shrink-0 rounded-full" />
                    <div className="flex-1 space-y-2">
                        <Skeleton className="h-3 w-28" />
                        <Skeleton className="h-3 w-full" />
                        <Skeleton className="h-3 w-3/5" />
                    </div>
                </div>
            ))}
        </div>
    );
}

/**
 * Textarea + submit. Keeps the draft when onSubmit throws (and shows why),
 * clears it on success. Ctrl/Cmd+Enter submits, Escape cancels.
 * While a submit is in flight the text is read-only and Cancel/Escape do
 * nothing, so the success path can't wipe text typed after sending or close
 * a composer whose post is still going through.
 * compact: a one-line field that opens up once focused or holding text.
 */
function Composer({ initialValue = "", placeholder, submitLabel, pending, onSubmit, onCancel, autoFocus, compact }: {
    initialValue?: string;
    placeholder?: string;
    submitLabel: string;
    pending: boolean;
    onSubmit: (body: string) => Promise<unknown>;
    onCancel?: () => void;
    autoFocus?: boolean;
    compact?: boolean;
}) {
    const { t } = useTranslation();
    const [value, setValue] = useState(initialValue);
    const [focused, setFocused] = useState(false);
    const [sending, setSending] = useState(false);
    const ref = useRef<HTMLTextAreaElement>(null);
    const busy = pending || sending;
    const trimmed = value.trim();
    const tooLong = value.length > COMMENT_MAX_LENGTH;
    const canSubmit = trimmed.length > 0 && !tooLong && !busy;
    const open = !compact || focused || value.length > 0;

    const submit = async () => {
        if (!canSubmit) return;
        setSending(true);
        try {
            await onSubmit(trimmed);
            setValue("");
            if (compact) ref.current?.blur();
        } catch (err) {
            toast.error(errorMessage(err, t));
        } finally {
            setSending(false);
        }
    };

    const cancel = () => {
        if (busy) return;
        if (onCancel) onCancel();
        else {
            setValue("");
            ref.current?.blur();
        }
    };

    const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
        if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            void submit();
        } else if (e.key === "Escape") {
            e.preventDefault();
            cancel();
        }
    };

    return (
        <div className="space-y-2">
            <textarea
                ref={ref}
                dir="auto"
                value={value}
                readOnly={busy}
                aria-busy={busy || undefined}
                autoFocus={autoFocus}
                placeholder={placeholder}
                aria-label={placeholder ?? submitLabel}
                rows={open ? 3 : 1}
                onChange={(e) => setValue(e.target.value)}
                onKeyDown={onKeyDown}
                onFocus={() => setFocused(true)}
                onBlur={() => setFocused(false)}
                className={cn(
                    "block w-full resize-none rounded-lg border border-border bg-background/60 px-3 py-2 text-sm leading-relaxed text-foreground",
                    "placeholder:text-muted-foreground transition-[border-color,box-shadow] duration-150",
                    "focus:border-primary/60 focus:outline-none focus:ring-2 focus:ring-primary/20",
                    busy && "opacity-70",
                    tooLong && "border-destructive/70 focus:border-destructive focus:ring-destructive/20",
                )}
            />
            {open && (
                <div className="flex items-center justify-end gap-2">
                    {value.length > COMMENT_MAX_LENGTH * 0.8 ? (
                        <span className={cn("me-auto text-xs tabular-nums", tooLong ? "text-destructive-ink" : "text-muted-foreground")}>
                            {value.length}/{COMMENT_MAX_LENGTH}
                        </span>
                    ) : (
                        <span className="me-auto text-xs text-muted-foreground">{t("discussion.shortcutHint")}</span>
                    )}
                    {(onCancel || compact) && (
                        // onMouseDown keeps the field from blurring (and closing) before the click lands
                        <Button variant="ghost" size="sm" className="h-7" disabled={busy} onMouseDown={(e) => e.preventDefault()} onClick={cancel}>
                            {t("discussion.cancel")}
                        </Button>
                    )}
                    <Button size="sm" className="h-7" disabled={!canSubmit} onMouseDown={(e) => e.preventDefault()} onClick={submit}>
                        {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />}
                        {submitLabel}
                    </Button>
                </div>
            )}
        </div>
    );
}

function errorMessage(err: unknown, t: (key: string) => string): string {
    if (err instanceof ApiError && err.status === 429) return t("discussion.errors.rateLimited");
    if (err instanceof ApiError && err.status === 404) return t("discussion.errors.gone");
    return t("discussion.errors.generic");
}
