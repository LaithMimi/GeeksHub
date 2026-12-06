"""Comments / Q&A on a file (B2).

Any signed-in user can read and post. Only the author edits; the author or
staff (ADMIN, MODERATOR) delete. Deletes are soft so replies keep their
context: the body is blanked and the list shows a placeholder while the
comment still has visible replies, and hides it once it has none.

Threads are one level deep: a reply's parent must be a live top-level
comment on the same file.

Posting notifies, never the poster: the file's uploader (comment_on_upload)
and, for a reply, the parent's author (comment_reply). Each person gets one
notification per comment.
"""
from collections import defaultdict
from datetime import datetime, timezone
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, Response
from sqlmodel import Session, select

from database import get_session
from models import AuditLog, Material, MaterialComment, User
from routers.account import _user_or_ip
from routers.auth import limiter
from schemas import CommentAuthor, CommentCreate, CommentResponse, CommentUpdate
from utils.auth_utils import get_verified_user
from utils.notify import notify

router = APIRouter(tags=["Comments"])

STAFF_ROLES = ("ADMIN", "MODERATOR")
EXCERPT_LENGTH = 140


def _is_staff(user: User) -> bool:
    return user.role in STAFF_ROLES


def _file_link(material: Material) -> str:
    return f"/courses/{material.course_id}/files/{material.id}?tab=discussion"


def _excerpt(body: str) -> str:
    flat = " ".join(body.split())
    return flat if len(flat) <= EXCERPT_LENGTH else flat[: EXCERPT_LENGTH - 1].rstrip() + "…"


def _get_material(session: Session, file_id: UUID) -> Material:
    material = session.get(Material, file_id)
    if not material:
        raise HTTPException(status_code=404, detail="File not found")
    return material


def _get_live_comment(session: Session, comment_id: UUID) -> MaterialComment:
    comment = session.get(MaterialComment, comment_id)
    if not comment or comment.deleted_at is not None:
        raise HTTPException(status_code=404, detail="Comment not found")
    return comment


def _utc(value: datetime | None) -> datetime | None:
    """Stored naive (UTC); send it with an offset so browsers don't read it as local time."""
    if value is None or value.tzinfo is not None:
        return value
    return value.replace(tzinfo=timezone.utc)


def _serialize(
    comment: MaterialComment,
    viewer: User,
    authors: dict[UUID, User],
    uploader_id: UUID,
    replies: list[CommentResponse] | None = None,
) -> CommentResponse:
    deleted = comment.deleted_at is not None
    author = authors.get(comment.user_id) if comment.user_id else None
    is_author = comment.user_id is not None and comment.user_id == viewer.id
    return CommentResponse(
        id=comment.id,
        parentId=comment.parent_id,
        body=None if deleted else comment.body,
        author=None if deleted or author is None else CommentAuthor(id=author.id, name=author.name),
        isUploader=not deleted and comment.user_id is not None and comment.user_id == uploader_id,
        isStaff=not deleted and author is not None and _is_staff(author),
        createdAt=_utc(comment.created_at),
        editedAt=None if deleted else _utc(comment.edited_at),
        deleted=deleted,
        canEdit=not deleted and is_author,
        canDelete=not deleted and (is_author or _is_staff(viewer)),
        replies=replies or [],
    )


def _authors(session: Session, comments: list[MaterialComment]) -> dict[UUID, User]:
    ids = {c.user_id for c in comments if c.user_id is not None}
    if not ids:
        return {}
    return {u.id: u for u in session.exec(select(User).where(User.id.in_(ids))).all()}


@router.get("/api/v1/files/{file_id}/comments", response_model=list[CommentResponse])
def list_comments(
    file_id: UUID,
    session: Session = Depends(get_session),
    user: User = Depends(get_verified_user),
):
    material = _get_material(session, file_id)
    rows = session.exec(
        select(MaterialComment)
        .where(MaterialComment.material_id == material.id)
        .order_by(MaterialComment.created_at, MaterialComment.id)
    ).all()
    authors = _authors(session, rows)

    replies_by_parent: dict[UUID, list[CommentResponse]] = defaultdict(list)
    for c in rows:
        # A deleted reply has nothing under it, so it is simply gone.
        if c.parent_id is not None and c.deleted_at is None:
            replies_by_parent[c.parent_id].append(_serialize(c, user, authors, material.uploader_id))

    out: list[CommentResponse] = []
    for c in rows:
        if c.parent_id is not None:
            continue
        replies = replies_by_parent.get(c.id, [])
        if c.deleted_at is not None and not replies:
            continue
        out.append(_serialize(c, user, authors, material.uploader_id, replies))
    return out


@router.post("/api/v1/files/{file_id}/comments", response_model=CommentResponse, status_code=201)
# shared_limit: one budget per user across all files (a plain limit is keyed by URL)
@limiter.shared_limit("10/minute", scope="post_comment", key_func=_user_or_ip)
def create_comment(
    request: Request,
    file_id: UUID,
    payload: CommentCreate,
    background_tasks: BackgroundTasks,
    session: Session = Depends(get_session),
    user: User = Depends(get_verified_user),
):
    material = _get_material(session, file_id)

    parent: MaterialComment | None = None
    if payload.parent_id is not None:
        parent = session.get(MaterialComment, payload.parent_id)
        if not parent or parent.material_id != material.id or parent.deleted_at is not None:
            raise HTTPException(status_code=404, detail="Comment not found")
        if parent.parent_id is not None:
            raise HTTPException(status_code=400, detail="Replies can only be made to top-level comments")

    comment = MaterialComment(
        material_id=material.id,
        user_id=user.id,
        parent_id=parent.id if parent else None,
        body=payload.body,
    )
    session.add(comment)

    _notify_recipients(session, background_tasks, user, material, comment, parent)

    session.commit()
    session.refresh(comment)
    return _serialize(comment, user, {user.id: user}, material.uploader_id)


def _notify_recipients(
    session: Session,
    background_tasks: BackgroundTasks,
    poster: User,
    material: Material,
    comment: MaterialComment,
    parent: MaterialComment | None,
) -> None:
    params = {"name": poster.name, "title": material.title, "excerpt": _excerpt(comment.body)}
    link = _file_link(material)
    notified: set[UUID] = {poster.id}

    # The parent's author first: "someone replied to you" is the more specific message.
    if parent is not None and parent.user_id is not None and parent.user_id not in notified:
        parent_author = session.get(User, parent.user_id)
        if parent_author:
            notify(session, background_tasks, parent_author, "comment_reply", params, link)
            notified.add(parent_author.id)

    if material.uploader_id not in notified:
        uploader = session.get(User, material.uploader_id)
        if uploader:
            notify(session, background_tasks, uploader, "comment_on_upload", params, link)


@router.patch("/api/v1/comments/{comment_id}", response_model=CommentResponse)
def update_comment(
    comment_id: UUID,
    payload: CommentUpdate,
    session: Session = Depends(get_session),
    user: User = Depends(get_verified_user),
):
    comment = _get_live_comment(session, comment_id)
    if comment.user_id != user.id:
        raise HTTPException(status_code=403, detail="Only the author can edit this comment")

    if payload.body != comment.body:
        comment.body = payload.body
        comment.edited_at = datetime.now(timezone.utc)
        session.add(comment)
        session.commit()
        session.refresh(comment)

    material = session.get(Material, comment.material_id)
    return _serialize(comment, user, {user.id: user}, material.uploader_id)


@router.delete("/api/v1/comments/{comment_id}", status_code=204)
def delete_comment(
    comment_id: UUID,
    session: Session = Depends(get_session),
    user: User = Depends(get_verified_user),
):
    comment = _get_live_comment(session, comment_id)
    is_author = comment.user_id == user.id
    if not is_author and not _is_staff(user):
        raise HTTPException(status_code=403, detail="Not allowed to delete this comment")

    if not is_author:
        # Moderation of someone else's words is audited; self-deletes are not.
        session.add(AuditLog(
            actor_id=user.id,
            actor_name=user.name,
            action="Delete",
            target_type="comment",
            target_ids=[str(comment.id)],
            meta_data={"materialId": str(comment.material_id), "authorId": str(comment.user_id) if comment.user_id else None},
        ))

    comment.body = ""
    comment.deleted_at = datetime.now(timezone.utc)
    session.add(comment)
    session.commit()
    return Response(status_code=204)
