import re
from typing import Annotated, List, Literal, Optional, Self
from uuid import UUID
from datetime import date, datetime
from pydantic import BaseModel, BeforeValidator, Field, StringConstraints, field_validator, model_validator

# --- Auth Payloads ---
class UserSignUp(BaseModel):
    """
    Pydantic model for user registration, including password validation.
    """
    username: str
    email: str
    password: str
    password_confirm: str
    major_id: UUID 

    # 1. Field Validator: Checks the strength of the password
    @field_validator('password')
    @classmethod
    def password_strength(cls, v: str) -> str:
        if len(v) < 8:
            raise ValueError('Password must be at least 8 characters')
        if not re.search(r"[A-Z]", v):
            raise ValueError('Password must contain at least one uppercase letter')
        if not re.search(r"[0-9]", v):
            raise ValueError('Password must contain at least one number')
        if not re.search(r"[!@#$%^&*(),.?\":{}|<>]", v):
            raise ValueError('Password must contain at least one special character')
        return v

    # 2. Model Validator: Checks if the two passwords match
    # We use mode='after' so this runs AFTER the individual fields are validated
    @model_validator(mode='after')
    def passwords_match(self) -> Self:
        if self.password != self.password_confirm:
            raise ValueError('Passwords do not match')
        return self    
    
class UserSignIn(BaseModel):
    email: str
    password: str   
    remember_me: bool = False

class ForgotPassword(BaseModel):
    email: str


_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


class ResendVerification(BaseModel):
    """Email is normalised (trimmed, lower-cased) and shape-checked, so empty or
    malformed input is a 422 from validation rather than a 500 downstream."""
    email: str = Field(max_length=254)

    @field_validator("email")
    @classmethod
    def normalise_email(cls, v: str) -> str:
        v = v.strip().lower()
        if not _EMAIL_RE.match(v):
            raise ValueError("Enter a valid email address")
        return v


class AccountDeleteConfirm(BaseModel):
    """Re-confirmation for DELETE /api/v1/me. Password accounts send `password`;
    accounts without one (non-`auth0|` identities) type their `email` instead.
    Which one is required is decided server-side from the account."""
    password: Optional[str] = Field(default=None, max_length=256)
    email: Optional[str] = Field(default=None, max_length=254)

# --- File Request Payloads ---
class FileRequestCreate(BaseModel):
    """
    Pydantic model for creating a new file request from the frontend.
    """
    course_id: UUID
    type_id: UUID
    title: str
    lecturer_id: UUID

class FileRequestEnriched(BaseModel):
    id: UUID
    title: str
    status: str
    academic_year: int
    material_year: int
    course_id: UUID
    course_name: str
    course_name_he: str | None = None
    course_name_ar: str | None = None
    lecturer_name: str
    lecturer_name_he: str | None = None
    lecturer_name_ar: str | None = None
    material_id: UUID | None = None
    points_awarded: int
    created_at: datetime
    admin_note: str | None = None

# --- ADMIN PAYLOADS ---
class AdminRequestUpdatePayload(BaseModel):
    """Fields an admin may edit on a file request (currently just the title)."""
    title: str = Field(min_length=1, max_length=200)

    @field_validator("title", mode="before")
    @classmethod
    def strip_title(cls, v: str) -> str:
        stripped = v.strip() if isinstance(v, str) else v
        if isinstance(stripped, str) and not stripped:
            raise ValueError("Title must not be blank")
        return stripped

class BulkActionPayload(BaseModel):
    request_ids: List[UUID]

class AdminRejectPayload(BaseModel):
    note: str | None = None

class BulkRejectPayload(BaseModel):
    request_ids: List[UUID]
    reason: str | None = None

# --- Gamification & Tracking Payloads ---
class TransactionResponse(BaseModel):
    id: UUID
    amount: int
    action: str
    reason: str
    created_at: datetime

class MyReputationResponse(BaseModel):
    userId: UUID
    totalPoints: int
    badge: str
    transactions: List[TransactionResponse]

class LeaderboardEntry(BaseModel):
    userId: UUID
    name: str
    totalPoints: int
    badge: str

class RecentFileResponse(BaseModel):
    id: UUID
    title: str
    courseId: UUID
    viewedAt: datetime

class ViewerSessionStartPayload(BaseModel):
    file_id: UUID

class ViewerSessionEndPayload(BaseModel):
    session_id: UUID

class ViewerHeartbeatPayload(BaseModel):
    session_id: UUID
    visited_pages: List[int] = Field(default=[], max_length=5000)
    active_seconds_to_add: int = 10

class NotePayload(BaseModel):
    content: str = Field(max_length=50_000)

class ChatMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(max_length=4000)

class AIChatRequest(BaseModel):
    fileId: UUID
    message: str = Field(max_length=2000)
    history: list[ChatMessage] = Field(default=[], max_length=20)

# --- Notification Payloads ---
class NotificationResponse(BaseModel):
    id: UUID
    kind: str
    title: str
    message: str
    link: Optional[str]
    read: bool
    createdAt: datetime

    class Config:
        from_attributes = True


# --- Settings Payloads ---
class SettingsResponse(BaseModel):
    language: str
    defaultMajorId: Optional[str]
    defaultYearId: Optional[int]
    notifyNewMaterials: bool
    notifyAdminUpdates: bool
    notifyComments: bool
    reduceMotion: bool
    compactMode: bool

class SettingsPatch(BaseModel):
    language: Optional[Literal["en", "he", "ar"]] = None
    defaultMajorId: Optional[str] = None
    defaultYearId: Optional[int] = Field(default=None, ge=1, le=4)
    notifyNewMaterials: Optional[bool] = None
    notifyAdminUpdates: Optional[bool] = None
    notifyComments: Optional[bool] = None
    reduceMotion: Optional[bool] = None
    compactMode: Optional[bool] = None


# --- Moderator Payloads ---
# NOTE: request bodies use camelCase to match the frontend convention
# (the apiClient sends camelCase and converts snake_case responses back).
class ModeratorUserUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=120)
    majorId: Optional[UUID] = None
    role: Optional[Literal["STUDENT", "MODERATOR", "ADMIN"]] = None
    isSubscribed: Optional[bool] = None

def _blank_name_to_none(v):
    if isinstance(v, str):
        v = v.strip()
        return v or None
    return v


# Optional Hebrew / Arabic catalog name (C3). Blank means "no translation".
# On updates, a field left out of the body keeps its value; null or "" clears it.
TranslatedName = Annotated[
    Optional[Annotated[str, StringConstraints(max_length=200)]],
    BeforeValidator(_blank_name_to_none),
    Field(default=None),
]
TRANSLATED_NAME_FIELDS = ("nameHe", "nameAr")


def apply_translated_names(payload: BaseModel, entity) -> None:
    """Copy nameHe / nameAr onto a Major, Course or Lecturer, only if sent."""
    if "nameHe" in payload.model_fields_set:
        entity.name_he = payload.nameHe
    if "nameAr" in payload.model_fields_set:
        entity.name_ar = payload.nameAr


class LecturerCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    nameHe: TranslatedName
    nameAr: TranslatedName

class LecturerUpdate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    nameHe: TranslatedName
    nameAr: TranslatedName

class CourseCreate(BaseModel):
    code: str = Field(min_length=1, max_length=40)
    name: str = Field(min_length=1, max_length=200)
    nameHe: TranslatedName
    nameAr: TranslatedName
    majorId: UUID
    yearId: int = Field(ge=1, le=4)
    semester: int = Field(ge=1, le=3)
    lecturerIds: List[UUID] = Field(min_length=1)

    @field_validator("code", "name", mode="before")
    @classmethod
    def strip_whitespace(cls, v: str) -> str:
        stripped = v.strip() if isinstance(v, str) else v
        if isinstance(stripped, str) and not stripped:
            raise ValueError("Field must not be blank")
        return stripped

    @field_validator("lecturerIds", mode="before")
    @classmethod
    def deduplicate_lecturers(cls, v: list) -> list:
        seen: set = set()
        unique: list = []
        for lid in v:
            if lid not in seen:
                seen.add(lid)
                unique.append(lid)
        return unique

class CourseUpdate(BaseModel):
    code: Optional[str] = Field(default=None, min_length=1, max_length=40)
    name: Optional[str] = Field(default=None, min_length=1, max_length=200)
    nameHe: TranslatedName
    nameAr: TranslatedName
    majorId: Optional[UUID] = None
    yearId: Optional[int] = Field(default=None, ge=1, le=4)
    semester: Optional[int] = Field(default=None, ge=1, le=3)
    lecturerIds: Optional[List[UUID]] = Field(default=None, min_length=1)

    @field_validator("code", "name", mode="before")
    @classmethod
    def strip_whitespace(cls, v: str | None) -> str | None:
        if v is None:
            return v
        stripped = v.strip() if isinstance(v, str) else v
        if isinstance(stripped, str) and not stripped:
            raise ValueError("Field must not be blank")
        return stripped

    @field_validator("lecturerIds", mode="before")
    @classmethod
    def deduplicate_lecturers(cls, v: list | None) -> list | None:
        if v is None:
            return v
        seen: set = set()
        unique: list = []
        for lid in v:
            if lid not in seen:
                seen.add(lid)
                unique.append(lid)
        return unique

class MajorCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    nameHe: TranslatedName
    nameAr: TranslatedName

class MajorUpdate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    nameHe: TranslatedName
    nameAr: TranslatedName


# --- Material Request Payloads ---
class MaterialRequestCreate(BaseModel):
    typeId: Optional[UUID] = None  # None = request any material for the course


# --- Tasks Payloads ---
class TaskCreate(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    date: str
    priority: Literal["normal", "high", "urgent"] = "normal"
    startHour: float = Field(default=12.0, ge=0, le=23.5)
    duration: float = Field(default=1.0, gt=0, le=12)

    @field_validator("date")
    @classmethod
    def valid_date(cls, v: str) -> str:
        date.fromisoformat(v)
        return v

class TaskPatch(BaseModel):
    title: Optional[str] = Field(default=None, min_length=1, max_length=200)
    date: Optional[str] = None
    priority: Optional[Literal["normal", "high", "urgent"]] = None
    startHour: Optional[float] = Field(default=None, ge=0, le=23.5)
    duration: Optional[float] = Field(default=None, gt=0, le=12)
    completed: Optional[bool] = None

    @field_validator("date")
    @classmethod
    def valid_date(cls, v: Optional[str]) -> Optional[str]:
        if v is not None:
            date.fromisoformat(v)
        return v

class TaskResponse(BaseModel):
    id: UUID
    title: str
    date: str
    startHour: float
    duration: float
    priority: str
    completed: bool
    createdAt: str

    class Config:
        from_attributes = True

class MaterialUpdatePayload(BaseModel):
    title: Optional[str] = None
    courseId: Optional[UUID] = None
    lecturerId: Optional[UUID] = None
    typeId: Optional[UUID] = None


# --- Feedback & NPS ---
_UUID_IN_TEXT = re.compile(
    r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", re.IGNORECASE
)


class FeedbackCreate(BaseModel):
    """Incoming feedback/NPS from a user. camelCase to match the frontend client."""
    score: Optional[int] = Field(default=None, ge=0, le=10)  # NPS 0–10; omit for pure feedback
    category: Literal["bug", "idea", "praise", "other"] = "other"
    comment: Optional[str] = Field(default=None, max_length=2000)
    page: Optional[str] = Field(default=None, max_length=300)
    source: Literal["form", "nps_prompt"] = "form"

    @field_validator("comment")
    @classmethod
    def blank_comment_to_none(cls, v: Optional[str]) -> Optional[str]:
        if v is not None:
            v = v.strip()
        return v or None

    @field_validator("page")
    @classmethod
    def sanitize_page(cls, v: Optional[str]) -> Optional[str]:
        """Strip UUID segments server-side so raw ids never reach storage,
        regardless of client (the frontend also sanitizes, as UX)."""
        if v is not None:
            v = _UUID_IN_TEXT.sub("…", v.strip())
        return v or None


class FeedbackResponse(BaseModel):
    id: UUID
    userId: UUID
    userName: str
    score: Optional[int]
    category: str
    comment: Optional[str]
    page: Optional[str]
    source: str
    createdAt: datetime


class NpsTrendPoint(BaseModel):
    date: str          # ISO date of the bucket start (weekly)
    npsScore: Optional[float]
    count: int


class FeedbackStats(BaseModel):
    total: int                    # all submissions
    responded: int                # submissions carrying an NPS score
    npsScore: Optional[float]     # −100..100, null when no scored responses yet
    promoters: int
    passives: int
    detractors: int
    distribution: dict[int, int]  # score 0–10 → count
    byCategory: dict[str, int]
    trend: List[NpsTrendPoint]

# --- File comments (B2) ---
COMMENT_MAX_LENGTH = 2000
CommentBody = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=COMMENT_MAX_LENGTH)]


class CommentCreate(BaseModel):
    body: CommentBody
    parent_id: Optional[UUID] = None


class CommentUpdate(BaseModel):
    body: CommentBody


class CommentAuthor(BaseModel):
    id: UUID
    name: str


class CommentResponse(BaseModel):
    id: UUID
    parentId: Optional[UUID]
    body: Optional[str]  # None once deleted
    author: Optional[CommentAuthor]  # None once deleted or the account is gone
    isUploader: bool
    isStaff: bool  # author is ADMIN or MODERATOR
    createdAt: datetime
    editedAt: Optional[datetime]
    deleted: bool
    canEdit: bool
    canDelete: bool
    replies: List["CommentResponse"] = []


# ---------------------------------------------------------------------------
# Reports on a file (B3)
# ---------------------------------------------------------------------------

REPORT_DETAILS_MAX_LENGTH = 1000
REPORT_NOTE_MAX_LENGTH = 500
ReportReason = Literal["wrong", "outdated", "duplicate", "copyright", "other"]
ReportStatus = Literal["open", "resolved", "dismissed"]


def _blank_to_none(v: Optional[str]) -> Optional[str]:
    if v is not None:
        v = v.strip()
    return v or None


class ReportCreate(BaseModel):
    reason: ReportReason
    details: Optional[str] = Field(default=None, max_length=REPORT_DETAILS_MAX_LENGTH)

    _clean_details = field_validator("details")(classmethod(lambda cls, v: _blank_to_none(v)))

    @model_validator(mode="after")
    def other_needs_details(self) -> Self:
        if self.reason == "other" and not self.details:
            raise ValueError("Tell us what's wrong when the reason is 'other'.")
        return self


class ReportDecision(BaseModel):
    """Body of resolve / dismiss. delete_file applies to resolve only."""
    note: Optional[str] = Field(default=None, max_length=REPORT_NOTE_MAX_LENGTH)
    delete_file: bool = False

    _clean_note = field_validator("note")(classmethod(lambda cls, v: _blank_to_none(v)))


class ReportPerson(BaseModel):
    id: Optional[UUID]
    name: str


class ReportResponse(BaseModel):
    id: UUID
    materialId: UUID
    materialTitle: str
    courseId: UUID
    courseName: str
    courseNameHe: Optional[str] = None
    courseNameAr: Optional[str] = None
    uploader: Optional[ReportPerson]
    reporter: Optional[ReportPerson]  # None once the reporter's account is deleted
    reason: ReportReason
    details: Optional[str]
    status: ReportStatus
    resolvedBy: Optional[ReportPerson]
    resolvedAt: Optional[datetime]
    resolutionNote: Optional[str]
    createdAt: datetime
    # Other open reports on the same file (so staff see the pile-up at a glance)
    openOnFile: int


class ReportCreated(BaseModel):
    id: UUID
    status: ReportStatus


# --- Current user (/me) ---
class MeResponse(BaseModel):
    """The User row plus the AI entitlement the frontend gates on."""
    id: UUID
    auth0_id: str
    email: str
    name: str
    role: str
    major_id: Optional[UUID] = None
    total_points: int
    is_subscribed: bool
    created_at: datetime
    has_ai_access: bool
    ai_access_source: Optional[Literal["staff", "subscription", "license"]] = None
    ai_monthly_quota: Optional[int] = None  # None = no cap
    ai_messages_used: int  # this calendar month (UTC)


# --- Institution licenses ---
_DOMAIN_RE = re.compile(r"^(?=.{4,253}$)([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$")
LICENSE_NAME_MAX_LENGTH = 120
LICENSE_QUOTA_MAX = 100_000


def _clean_domain(v: Optional[str]) -> Optional[str]:
    if v is None:
        return None
    v = v.strip().lower().lstrip("@")
    if not _DOMAIN_RE.match(v):
        raise ValueError("Enter an email domain like post.jce.ac.il")
    return v


def _clean_name(v: Optional[str]) -> Optional[str]:
    if v is None:
        return None
    v = v.strip()
    if not v:
        raise ValueError("Name can't be empty")
    return v


class LicenseCreate(BaseModel):
    name: str = Field(max_length=LICENSE_NAME_MAX_LENGTH)
    email_domain: str
    starts_on: date
    ends_on: date
    monthly_ai_quota: Optional[int] = Field(default=None, ge=1, le=LICENSE_QUOTA_MAX)

    _clean_domain = field_validator("email_domain")(classmethod(lambda cls, v: _clean_domain(v)))
    _clean_name = field_validator("name")(classmethod(lambda cls, v: _clean_name(v)))

    @model_validator(mode="after")
    def ends_after_start(self) -> Self:
        if self.ends_on < self.starts_on:
            raise ValueError("ends_on must be on or after starts_on")
        return self


class LicenseUpdate(BaseModel):
    """Only the fields sent change. Send monthly_ai_quota: null to remove the cap."""
    name: Optional[str] = Field(default=None, max_length=LICENSE_NAME_MAX_LENGTH)
    email_domain: Optional[str] = None
    starts_on: Optional[date] = None
    ends_on: Optional[date] = None
    monthly_ai_quota: Optional[int] = Field(default=None, ge=1, le=LICENSE_QUOTA_MAX)

    _clean_domain = field_validator("email_domain")(classmethod(lambda cls, v: _clean_domain(v)))
    _clean_name = field_validator("name")(classmethod(lambda cls, v: _clean_name(v)))

    @model_validator(mode="after")
    def required_fields_not_null(self) -> Self:
        for f in ("name", "email_domain", "starts_on", "ends_on"):
            if f in self.model_fields_set and getattr(self, f) is None:
                raise ValueError(f"{f} can't be null")
        return self


class LicenseResponse(BaseModel):
    id: UUID
    name: str
    email_domain: str
    starts_on: date
    ends_on: date
    monthly_ai_quota: Optional[int]
    status: Literal["scheduled", "active", "expired"]
    created_at: datetime


class LicenseUsage(BaseModel):
    license_id: UUID
    month: date  # first day of the reported month
    eligible_students: int  # student accounts on the license's domain
    active_students: int  # of those, sent at least one AI message this month
    ai_messages: int
    students_at_quota: int  # 0 when the license has no cap
