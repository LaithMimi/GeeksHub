from typing import Optional
from uuid import UUID, uuid4
from datetime import date, datetime, timezone
from sqlmodel import Relationship, SQLModel, Field, UniqueConstraint
import sqlalchemy as sa
from sqlalchemy import Column, ForeignKey, JSON, Index, String, text
from pgvector.sqlalchemy import Vector
from typing import List, Dict, Any

# --- Database Models ---

class User(SQLModel, table=True):
    """
    Represents a user in the system.
    Users can be students or have other roles, and are linked to a major.
    """
    __tablename__ = "users"
    id: UUID = Field(default_factory=uuid4, primary_key=True)
    auth0_id: str = Field(index=True, unique=True) # Unique identifier from Auth0 for external authentication
    email: str = Field(index=True, unique=True) # User's email, must be unique
    name: str # User's full name
    role: str = Field(default="STUDENT") # Default role is student
    major_id: Optional[UUID] = Field(default=None, foreign_key="majors.id", index=True) # Foreign key linking users to their selected major
    total_points: int = Field(default=0, index=True) # Total reputation points accumulated by the user
    is_subscribed: bool = Field(default=False) # Grants AI features. Set by moderators today; by the payment webhook later.
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc)) # Timestamp of user creation

class Major(SQLModel, table=True):
    """
    Represents an academic major offered by the institution.
    """
    __tablename__ = "majors"
    id: UUID = Field(default_factory=uuid4, primary_key=True)
    name: str = Field(unique=True) # Full name of the major (e.g., "Computer Science")
    slug: str = Field(unique=True) # URL-friendly identifier for the major (e.g., "computer-science")
    # Optional translations (C3). The client shows the one for the UI language,
    # falling back to name (English).
    name_he: Optional[str] = None
    name_ar: Optional[str] = None

class Course(SQLModel, table=True):
    """
    Represents a specific course within a major.
    """
    __tablename__ = "courses"
    id: UUID = Field(default_factory=uuid4, primary_key=True)
    code: str = Field(index=True, unique=True) # Course code (e.g., "CS101")
    name: str # Full name of the course (e.g., "Introduction to Programming")
    name_he: Optional[str] = None  # translations, see Major
    name_ar: Optional[str] = None
    major_id: UUID = Field(foreign_key="majors.id", index=True) # Foreign key linking to the major this course belongs to
    year_id: int # Academic year the course is typically offered (e.g., 1 for freshman year)
    semester: int # Semester the course is typically offered (e.g., 1 for Fall, 2 for Spring)

class Lecturer(SQLModel, table=True):
    """
    Represents a lecturer or professor associated with courses and materials.
    """
    __tablename__ = "lecturers"

    id: UUID = Field(default_factory=uuid4, primary_key=True)
    name: str = Field(index=True, unique=True) # Full name of the lecturer (e.g., "Dr. Jane Smith")
    name_he: Optional[str] = None  # translations, see Major
    name_ar: Optional[str] = None

class MaterialType(SQLModel, table=True):
    """
    Defines different types of study materials (e.g., 'slides', 'exam', 'notes').
    """
    __tablename__ = "material_types"
    id: UUID = Field(default_factory=uuid4, primary_key=True) # unique identifier for the material type
    display_name: str # User-friendly name for the material type (e.g., "Lecture Slides")

# approved files
class Material(SQLModel, table=True):
    __tablename__ = "materials"
    
    id: UUID = Field(default_factory=uuid4, primary_key=True, index=True)
    title: str
    academic_year: int #e.g., 1, 2, 3, or 4
    material_year: int # The year the material is relevant to (e.g., 2020 for "Midterm 2020")
    course_id: UUID = Field(foreign_key="courses.id", index=True)
    lecturer_id: UUID = Field(foreign_key="lecturers.id", index=True)
    type_id: UUID = Field(foreign_key="material_types.id", index=True)
    uploader_id: UUID = Field(foreign_key="users.id") # Keep track of who gets the credit!
    notes: str | None = None
    
    # This will be the REAL Google Cloud Storage URL
    file_url: str 
    
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

    # RAG embedding job tracking (PRA-009): pending -> processing -> done | empty | failed
    embedding_status: str = Field(default="pending", index=True)
    embedding_attempts: int = Field(default=0)
    embedding_error: str | None = None
    embedding_updated_at: datetime | None = None

# Community Contributions
class FileRequest(SQLModel, table=True):
    """
    Represents a user's request to upload a file, awaiting moderation.
    """
    __tablename__ = "file_requests"
    id: UUID = Field(default_factory=uuid4, primary_key=True)
    user_id: UUID = Field(foreign_key="users.id", index=True) # User who submitted the request
    course_id: UUID = Field(foreign_key="courses.id") # Course the requested file is for
    type_id: UUID = Field(foreign_key="material_types.id") # Type of material being requested
    title: str # Proposed title for the file
    academic_year: int # e.g., 1, 2, 3, or 4
    material_year: int # e.g., 2020 for "Midterm 2020"
    file_url: str # Temporary GCS path - URL to the uploaded file awaiting approval
    lecturer_id: UUID = Field(foreign_key="lecturers.id") # Lecturer associated with the material
    status: str = Field(default="pending", index=True) # Current status of the request (e.g., PENDING, APPROVED, REJECTED)
    notes: str | None = None # Optional field for moderators to provide feedback on the request
    admin_note: str | None = None # Private notes only visible to admins
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc)) # Timestamp of request submission
    lecturer: Lecturer| None = Relationship()

class MaterialRequest(SQLModel, table=True):
    """
    A student's request for materials (optionally of a specific type) in a course.
    Drives the cohort notification broadcast and the bonus-XP reward granted when
    an approved upload fulfills it.
    """
    __tablename__ = "material_requests"
    id: UUID = Field(default_factory=uuid4, primary_key=True)
    course_id: UUID = Field(foreign_key="courses.id", index=True)
    type_id: Optional[UUID] = Field(default=None, foreign_key="material_types.id")  # None = any material
    requested_by: UUID = Field(foreign_key="users.id", index=True)
    status: str = Field(default="open", index=True)  # open | fulfilled
    fulfilled_by_request_id: Optional[UUID] = Field(default=None, foreign_key="file_requests.id")
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    fulfilled_at: Optional[datetime] = Field(default=None)

class PointsTransaction(SQLModel, table=True):
    __tablename__ = "points_transactions"
    
    id: UUID = Field(default_factory=uuid4, primary_key=True)
    user_id: UUID = Field(foreign_key="users.id", index=True)
    amount: int # e.g., +10
    action: str # e.g., "upload_approval"
    reason: str # e.g., "File Approved: Midterm 2018"
    request_id: UUID | None = Field(default=None, foreign_key="file_requests.id", index=True) # To prevent double-awarding XP
    source_id: str | None = Field(default=None, unique=True, index=True) # Unique string for non-request events (e.g., 'daily_login:2026-03-19')
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

    # This prevents double-awarding XP for the exact same file request!
    __table_args__ = (
        UniqueConstraint("request_id", "action", name="uq_request_action"),
    )

class UserRecentFile(SQLModel, table=True):
    __tablename__ = "user_recent_files"
    # Using a composite primary key so a user only has ONE recent entry per file
    user_id: UUID = Field(foreign_key="users.id", primary_key=True)
    file_id: UUID = Field(foreign_key="materials.id", primary_key=True, ondelete="CASCADE")
    viewed_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc), index=True)

class UserPlatformSession(SQLModel, table=True):
    __tablename__ = "user_platform_sessions"
    id: UUID = Field(default_factory=uuid4, primary_key=True)
    user_id: UUID = Field(foreign_key="users.id", index=True)
    started_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    active_seconds: int = Field(default=0)
    intervals_awarded: int = Field(default=0)

class UserCourseActivity(SQLModel, table=True):
    __tablename__ = "user_course_activities"
    user_id: UUID = Field(foreign_key="users.id", primary_key=True)
    course_id: UUID = Field(foreign_key="courses.id", primary_key=True)
    status: str = Field(default="not_started") # not_started, exploring, engaged, completed
    files_completed: int = Field(default=0)
    total_files: int = Field(default=0)

class FileViewingSession(SQLModel, table=True):
    __tablename__ = "file_viewing_sessions"
    
    id: UUID = Field(default_factory=uuid4, primary_key=True)
    user_id: UUID = Field(foreign_key="users.id", index=True)
    file_id: UUID = Field(foreign_key="materials.id", ondelete="CASCADE")
    course_id: UUID = Field(foreign_key="courses.id")
    
    started_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    active_seconds: int = Field(default=0)
    required_active_seconds: int = Field(default=300) # Our computed target time
    total_pages: int = Field(default=10) # Server-authoritative page count, never from client
    completion_score: float = Field(default=0.0)
    is_complete: bool = Field(default=False)
    ended_at: datetime | None = None  # set by POST /me/viewer/session-end

class UserNote(SQLModel, table=True):
    __tablename__ = "user_notes"
    # Composite primary key: A user only has ONE note document per file
    user_id: UUID = Field(foreign_key="users.id", primary_key=True)
    file_id: UUID = Field(foreign_key="materials.id", primary_key=True, ondelete="CASCADE")
    content: str
    updated_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

class MaterialComment(SQLModel, table=True):
    """
    A question or comment on a file (B2). One level of replies: a reply's
    parent is always a top-level comment on the same material.

    Deleting keeps the row (deleted_at set, body blanked) so replies stay in
    context; the list hides a deleted comment once it has no replies left.
    user_id goes NULL when the author's account is deleted.
    """
    __tablename__ = "material_comments"

    id: UUID = Field(default_factory=uuid4, primary_key=True)
    material_id: UUID = Field(foreign_key="materials.id", index=True, ondelete="CASCADE")
    user_id: UUID | None = Field(default=None, foreign_key="users.id", index=True, ondelete="SET NULL")
    parent_id: UUID | None = Field(default=None, foreign_key="material_comments.id", index=True, ondelete="CASCADE")
    body: str
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    edited_at: datetime | None = None
    deleted_at: datetime | None = None


class AuditLog(SQLModel, table=True):
    __tablename__ = "audit_logs"
    id: UUID = Field(default_factory=uuid4, primary_key=True)
    timestamp: datetime = Field(default_factory=lambda: datetime.now(timezone.utc), index=True)
    # Audit rows outlive the actor: deleting a staff account nulls actor_id and
    # keeps actor_name, so the trail of what they did stays readable.
    actor_id: UUID | None = Field(default=None, foreign_key="users.id", index=True, ondelete="SET NULL")
    actor_name: str
    action: str = Field(index=True) # approve, reject, bulk_approve, bulk_reject, undo_approve, undo_reject
    target_type: str # e.g. "file_request"
    target_ids: List[str] = Field(default=[], sa_column=Column(JSON))
    meta_data: Dict[str, Any] = Field(default={}, sa_column=Column(JSON))

# RAG (Retrieval Augmented Generation)
class MaterialChunk(SQLModel, table=True):
    __tablename__ = "material_chunks"

    id: UUID = Field(default_factory=uuid4, primary_key=True)
    material_id: UUID = Field(foreign_key="materials.id", ondelete="CASCADE")
    content: str
    # gemini-embedding-001 truncated to 1536 dims (fits under pgvector HNSW 2000-dim limit)
    embedding: list[float] = Field(sa_column=Column(Vector(1536))) 
    page_number: int | None = None
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

    __table_args__ = (
        Index(
            "hnsw_index_for_material_chunks", 
            "embedding", 
            postgresql_using="hnsw", 
            postgresql_with={"m": 16, "ef_construction": 64}, 
            postgresql_ops={"embedding": "vector_cosine_ops"}
        ),
    )

class CourseLecturer(SQLModel, table=True):
    """Junction table: which lecturers teach which courses."""
    __tablename__ = "course_lecturers"

    course_id: UUID = Field(foreign_key="courses.id", primary_key=True)
    lecturer_id: UUID = Field(foreign_key="lecturers.id", primary_key=True)


class CourseMajor(SQLModel, table=True):
    """Junction table: other majors that also take a course.

    A course's home major stays in Course.major_id; a course shared across
    majors (Calculus 1 for Software, CS and Info Systems) gets one row here per
    additional major. Keyed by course code, the college's identity for a course,
    so a renamed code carries its links with it.
    """
    __tablename__ = "course_majors"

    course_code: str = Field(
        sa_column=Column(
            String,
            ForeignKey("courses.code", onupdate="CASCADE", ondelete="CASCADE"),
            primary_key=True,
        )
    )
    major_id: UUID = Field(
        sa_column=Column(
            sa.Uuid,
            ForeignKey("majors.id", ondelete="CASCADE"),
            primary_key=True,
            index=True,
        )
    )


class UserNotification(SQLModel, table=True):
    __tablename__ = "user_notifications"

    id: UUID = Field(default_factory=uuid4, primary_key=True)
    user_id: UUID = Field(foreign_key="users.id", index=True)
    kind: str = Field(default="general")  # see utils.notify.KINDS; picks the email setting and template
    title: str
    message: str
    link: str | None = None  # in-app path to open on click, e.g. /courses/<id>/files/<id>
    read: bool = Field(default=False)
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc), index=True)


class RevokedToken(SQLModel, table=True):
    """
    Auth0's /oauth/revoke endpoint only revokes refresh tokens, not bare access
    tokens — and this app's password-grant login never requests a refresh token
    (no offline_access scope). Since the access token is a stateless RS256 JWT,
    the only way to actually invalidate one on signout is to track it ourselves
    and reject it during verification even though its signature still checks out.
    """
    __tablename__ = "revoked_tokens"

    token_hash: str = Field(primary_key=True)
    expires_at: datetime = Field(index=True)
    revoked_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class PinnedCourse(SQLModel, table=True):
    __tablename__ = "pinned_courses"

    user_id: UUID = Field(foreign_key="users.id", primary_key=True)
    course_id: UUID = Field(foreign_key="courses.id", primary_key=True)
    pinned_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class UserSettings(SQLModel, table=True):
    """One row per user — created on first GET with defaults."""
    __tablename__ = "user_settings"

    user_id: UUID = Field(foreign_key="users.id", primary_key=True)
    language: str = Field(default="en")
    default_major_id: Optional[UUID] = Field(default=None)
    default_year_id: Optional[int] = Field(default=None)
    notify_new_materials: bool = Field(default=True)  # opt-out: on by default, user disables in Settings
    notify_admin_updates: bool = Field(default=False)
    notify_comments: bool = Field(default=True)  # replies on files I uploaded or commented on (B2)
    reduce_motion: bool = Field(default=False)
    compact_mode: bool = Field(default=False)


# Tasks
class UserTask(SQLModel, table=True):
    """Personal learning-plan tasks created by a student."""
    __tablename__ = "user_tasks"

    id: UUID = Field(default_factory=uuid4, primary_key=True)
    user_id: UUID = Field(foreign_key="users.id", index=True)
    title: str
    date: str  # stored as "YYYY-MM-DD" — keeps it simple, no TZ issues
    start_hour: float = Field(default=12.0)  # 0–23, supports 0.5 steps
    duration: float = Field(default=1.0)     # hours
    priority: str = Field(default="normal")  # "normal" | "high" | "urgent"
    completed: bool = Field(default=False)
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

    __table_args__ = (
        Index("idx_user_tasks_user_date", "user_id", "date"),
    )


# Feedback & NPS
class FeedbackSubmission(SQLModel, table=True):
    """
    A single user feedback / NPS response. `score` (0–10) is only present for NPS
    answers; free-form feedback leaves it null. Enum-like `category`/`source` are
    stored as plain strings (validated in the schemas), matching the rest of the app.
    """
    __tablename__ = "feedback_submissions"

    id: UUID = Field(default_factory=uuid4, primary_key=True)
    user_id: UUID = Field(foreign_key="users.id", index=True)
    score: Optional[int] = Field(default=None)          # NPS 0–10; null for pure feedback
    category: str = Field(default="other", index=True)  # bug | idea | praise | other
    comment: Optional[str] = Field(default=None)
    page: Optional[str] = Field(default=None)           # route/context captured client-side
    source: str = Field(default="form")                 # form | nps_prompt
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc), index=True)

# Reports (B3)
class MaterialReport(SQLModel, table=True):
    """
    A student's report that a file is wrong, outdated, a duplicate, a copyright
    problem, or something else. Staff resolve it (optionally deleting the file)
    or dismiss it; the reporter is notified either way.

    reason and status are plain strings validated in the schemas, matching the
    rest of the app. One open report per reporter per file (partial unique
    index); once closed, the same student may report the file again.
    The reports go with the file (CASCADE); reporter_id / resolved_by go NULL
    when that account is deleted.
    """
    __tablename__ = "material_reports"

    id: UUID = Field(default_factory=uuid4, primary_key=True)
    material_id: UUID = Field(foreign_key="materials.id", index=True, ondelete="CASCADE")
    reporter_id: UUID | None = Field(default=None, foreign_key="users.id", index=True, ondelete="SET NULL")
    reason: str  # wrong | outdated | duplicate | copyright | other
    details: str | None = None
    status: str = Field(default="open", index=True)  # open | resolved | dismissed
    resolved_by: UUID | None = Field(default=None, foreign_key="users.id", ondelete="SET NULL")
    resolved_at: datetime | None = None
    resolution_note: str | None = None
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

    __table_args__ = (
        Index(
            "uq_material_reports_open_per_reporter",
            "reporter_id", "material_id",
            unique=True,
            postgresql_where=text("status = 'open'"),
        ),
    )


class InstitutionLicense(SQLModel, table=True):
    """An institution (e.g. a student council) paying for AI access for all its
    students. Every non-staff account whose email ends in @email_domain gets the
    AI companion from starts_on through ends_on (inclusive, UTC dates).
    Overlapping licenses for one domain are refused by the API."""
    __tablename__ = "institution_licenses"
    id: UUID = Field(default_factory=uuid4, primary_key=True)
    name: str  # who pays, e.g. "JCE Student Council 2026-27"
    email_domain: str = Field(index=True)  # lowercase, no "@", e.g. "post.jce.ac.il"
    starts_on: date
    ends_on: date
    monthly_ai_quota: Optional[int] = None  # AI messages per student per calendar month; None = no cap
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class AiUsage(SQLModel, table=True):
    """AI chat messages a user sent in one calendar month (UTC). Counted for
    everyone (for usage reports); a cap is enforced only for license users."""
    __tablename__ = "ai_usage"
    user_id: UUID = Field(foreign_key="users.id", primary_key=True, ondelete="CASCADE")
    month: date = Field(primary_key=True)  # first day of the month
    messages: int = Field(default=0)
