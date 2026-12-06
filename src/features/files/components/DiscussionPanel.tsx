/**
 * Discussion tab of a file: questions and comments, one level of replies.
 *
 * The server decides what each viewer may do (canEdit / canDelete) and what
 * is shown (a deleted comment stays as a placeholder only while it has
 * replies), so this component renders the thread as given and refetches
 * after every change.
 *
 * Render with key={fileId}: drafts and open editors belong to one file.
 */
import { useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Loader2, MessagesSquare, Pencil, Reply, Send, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { ApiError } from "@/lib/apiClient";
import { safeDistanceToNow, useDateLocale } from "@/i18n/dateLocale";
import { COMMENT_MAX_LENGTH, type FileComment } from "@/features/files/api/commentService";
import { useCommentMutations, useComments } from "@/features/files/hooks/useComments";

interface DiscussionPanelProps {
    fileId: string;
}

export function DiscussionPanel({ fileId }: DiscussionPanelProps) {
    const { t } = useTranslation();
    const { data: comments, isLoading, isError, refetch } = useComments(fileId);
    const { create } = useCommentMutations(fileId);

    return (
        <div className="flex h-full flex-col min-h-0">
            <div className="flex-1 overflow-y-auto px-3 py-3 space-y-3 min-h-0">
                {isLoading && (
                    <div className="flex justify-center py-8 text-muted-foreground" role="status" aria-label={t("discussion.loading")}>
                        <Loader2 className="h-5 w-5 animate-spin" />
                    </div>
                )}

                {isError && (
                    <div className="flex flex-col items-center gap-2 py-8 text-center text-sm text-muted-foreground">
                        <p>{t("discussion.loadError")}</p>
                        <Button variant="outline" size="sm" onClick={() => refetch()}>{t("discussion.retry")}</Button>
                    </div>
                )}

                {comments && comments.length === 0 && (
                    <div className="flex flex-col items-center gap-2 py-10 text-center text-muted-foreground">
                        <MessagesSquare className="h-8 w-8 opacity-50" />
                        <p className="text-sm font-medium text-foreground/80">{t("discussion.emptyTitle")}</p>
                        <p className="text-xs max-w-[240px]">{t("discussion.emptyDesc")}</p>
                    </div>
                )}

                {comments?.map((c) => <Thread key={c.id} fileId={fileId} comment={c} />)}
            </div>

            <div className="border-t border-border p-3 shrink-0">
                <Composer
                    placeholder={t("discussion.placeholder")}
                    submitLabel={t("discussion.post")}
                    pending={create.isPending}
                    onSubmit={(body) => create.mutateAsync({ body })}
                />
            </div>
        </div>
    );
}

function Thread({ fileId, comment }: { fileId: string; comment: FileComment }) {
    const { t } = useTranslation();
    const { create } = useCommentMutations(fileId);
    const [replying, setReplying] = useState(false);

    return (
        <div className="rounded-xl border border-border/60 bg-foreground/[0.03] p-3">
            <CommentItem
                fileId={fileId}
                comment={comment}
                onReply={comment.deleted ? undefined : () => setReplying((v) => !v)}
            />

            {(comment.replies.length > 0 || replying) && (
                <div className="mt-3 space-y-3 border-s-2 border-border/60 ps-3">
                    {comment.replies.map((r) => <CommentItem key={r.id} fileId={fileId} comment={r} />)}
                    {replying && (
                        <Composer
                            autoFocus
                            placeholder={t("discussion.replyPlaceholder")}
                            submitLabel={t("discussion.reply")}
                            pending={create.isPending}
                            onCancel={() => setReplying(false)}
                            onSubmit={async (body) => {
                                await create.mutateAsync({ body, parentId: comment.id });
                                setReplying(false);
                            }}
                        />
                    )}
                </div>
            )}
        </div>
    );
}

function CommentItem({ fileId, comment, onReply }: {
    fileId: string;
    comment: FileComment;
    onReply?: () => void;
}) {
    const { t } = useTranslation();
    const dateLocale = useDateLocale();
    const { update, remove } = useCommentMutations(fileId);
    const [editing, setEditing] = useState(false);
    const [confirmingDelete, setConfirmingDelete] = useState(false);

    if (comment.deleted) {
        return <p className="text-xs italic text-muted-foreground">{t("discussion.deleted")}</p>;
    }

    const handleDelete = async () => {
        try {
            await remove.mutateAsync(comment.id);
        } catch (err) {
            toast.error(errorMessage(err, t));
            setConfirmingDelete(false);
        }
    };

    return (
        <article aria-label={t("discussion.commentBy", { name: comment.author?.name ?? t("discussion.formerUser") })}>
            <header className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                <span className="font-semibold text-foreground">{comment.author?.name ?? t("discussion.formerUser")}</span>
                {comment.isUploader && (
                    <span className="rounded-full bg-blue-500/15 px-1.5 py-0.5 text-[10px] font-medium text-blue-400">
                        {t("discussion.uploader")}
                    </span>
                )}
                <span className="text-muted-foreground">{safeDistanceToNow(comment.createdAt, dateLocale)}</span>
                {comment.editedAt && <span className="text-muted-foreground">· {t("discussion.edited")}</span>}
            </header>

            {editing ? (
                <div className="mt-2">
                    <Composer
                        autoFocus
                        initialValue={comment.body ?? ""}
                        submitLabel={t("discussion.save")}
                        pending={update.isPending}
                        onCancel={() => setEditing(false)}
                        onSubmit={async (body) => {
                            await update.mutateAsync({ id: comment.id, body });
                            setEditing(false);
                        }}
                    />
                </div>
            ) : (
                <p dir="auto" className="mt-1 whitespace-pre-wrap break-words text-sm text-foreground/90">{comment.body}</p>
            )}

            {!editing && (
                <div className="mt-1.5 flex items-center gap-1 text-xs">
                    {confirmingDelete ? (
                        <>
                            <span className="text-muted-foreground">{t("discussion.confirmDelete")}</span>
                            <Button variant="ghost" size="sm" className="h-6 px-2 text-xs text-red-400"
                                    disabled={remove.isPending} onClick={handleDelete}>
                                {t("discussion.confirmYes")}
                            </Button>
                            <Button variant="ghost" size="sm" className="h-6 px-2 text-xs"
                                    onClick={() => setConfirmingDelete(false)}>
                                {t("discussion.cancel")}
                            </Button>
                        </>
                    ) : (
                        <>
                            {onReply && (
                                <ActionButton icon={Reply} label={t("discussion.reply")} onClick={onReply} />
                            )}
                            {comment.canEdit && (
                                <ActionButton icon={Pencil} label={t("discussion.edit")} onClick={() => setEditing(true)} />
                            )}
                            {comment.canDelete && (
                                <ActionButton icon={Trash2} label={t("discussion.delete")} onClick={() => setConfirmingDelete(true)} />
                            )}
                        </>
                    )}
                </div>
            )}
        </article>
    );
}

function ActionButton({ icon: Icon, label, onClick }: {
    icon: typeof Reply;
    label: string;
    onClick: () => void;
}) {
    return (
        <button
            type="button"
            onClick={onClick}
            className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-muted-foreground hover:bg-foreground/5 hover:text-foreground transition-colors"
        >
            <Icon className="h-3 w-3" />
            {label}
        </button>
    );
}

/**
 * Textarea + submit. Keeps the draft when onSubmit throws (and shows why),
 * clears it on success. Ctrl/Cmd+Enter submits.
 */
function Composer({ initialValue = "", placeholder, submitLabel, pending, onSubmit, onCancel, autoFocus }: {
    initialValue?: string;
    placeholder?: string;
    submitLabel: string;
    pending: boolean;
    onSubmit: (body: string) => Promise<unknown>;
    onCancel?: () => void;
    autoFocus?: boolean;
}) {
    const { t } = useTranslation();
    const [value, setValue] = useState(initialValue);
    const trimmed = value.trim();
    const tooLong = value.length > COMMENT_MAX_LENGTH;
    const canSubmit = trimmed.length > 0 && !tooLong && !pending;

    const submit = async () => {
        if (!canSubmit) return;
        try {
            await onSubmit(trimmed);
            setValue("");
        } catch (err) {
            toast.error(errorMessage(err, t));
        }
    };

    const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
        if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            void submit();
        }
    };

    return (
        <div className="space-y-2">
            <Textarea
                dir="auto"
                value={value}
                autoFocus={autoFocus}
                placeholder={placeholder}
                aria-label={placeholder ?? submitLabel}
                onChange={(e) => setValue(e.target.value)}
                onKeyDown={onKeyDown}
                className="min-h-[64px] resize-none text-sm"
            />
            <div className="flex items-center justify-end gap-2">
                {value.length > COMMENT_MAX_LENGTH * 0.8 && (
                    <span className={`me-auto text-[11px] tabular-nums ${tooLong ? "text-red-400" : "text-muted-foreground"}`}>
                        {value.length}/{COMMENT_MAX_LENGTH}
                    </span>
                )}
                {onCancel && (
                    <Button variant="ghost" size="sm" onClick={onCancel}>{t("discussion.cancel")}</Button>
                )}
                <Button size="sm" disabled={!canSubmit} onClick={submit} className="gap-1.5">
                    {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5 rtl:-scale-x-100" />}
                    {submitLabel}
                </Button>
            </div>
        </div>
    );
}

function errorMessage(err: unknown, t: (key: string) => string): string {
    if (err instanceof ApiError && err.status === 429) return t("discussion.errors.rateLimited");
    if (err instanceof ApiError && err.status === 404) return t("discussion.errors.gone");
    return t("discussion.errors.generic");
}
