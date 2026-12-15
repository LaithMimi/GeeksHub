"""The one way to notify a user: an in-app row, plus an email when allowed.

Every notification has a kind. The kind picks the message template (in the
recipient's language) and the user setting that gates the email:

    kind                  setting                 emailed
    material_approved     notify_admin_updates    yes
    material_rejected     notify_admin_updates    yes
    request_fulfilled     notify_new_materials    yes
    material_requested    notify_new_materials    no   (cohort broadcast: in-app only)
    comment_on_upload     notify_comments         yes
    comment_reply         notify_comments         yes
    report_outcome        notify_admin_updates    yes
    general               notify_admin_updates    yes

The setting gates the email only; the in-app row is always written. A user
who never opened Settings has no settings row and gets the model defaults.

The email is queued on FastAPI BackgroundTasks, which run only after a
successful response, so a request that fails after notify() never emails.
"""
import html as html_lib
import logging
from dataclasses import dataclass
from uuid import UUID

from fastapi import BackgroundTasks
from sqlmodel import Session, select

from models import User, UserNotification, UserSettings
from utils.brand import brand_name
from utils.email import (
    email_enabled,
    frontend_url,
    make_unsubscribe_token,
    send_email,
    unsubscribe_url,
)

logger = logging.getLogger(__name__)

LANGUAGES = ("en", "he", "ar")
RTL_LANGUAGES = frozenset({"he", "ar"})


@dataclass(frozen=True)
class Kind:
    setting: str
    email: bool
    # language -> (title, body); bodies are str.format templates over the kind's params
    text: dict[str, tuple[str, str]]


KINDS: dict[str, Kind] = {
    "material_approved": Kind("notify_admin_updates", True, {
        "en": ("Upload Approved", 'Your upload "{title}" has been approved and is now live.'),
        "he": ("ההעלאה אושרה", 'ההעלאה שלך "{title}" אושרה וזמינה עכשיו באתר.'),
        "ar": ("تمت الموافقة على الملف", 'تمت الموافقة على ملفك "{title}" وهو متاح الآن.'),
    }),
    "material_rejected": Kind("notify_admin_updates", True, {
        "en": ("Upload Rejected", 'Your upload "{title}" was rejected{reason}.'),
        "he": ("ההעלאה נדחתה", 'ההעלאה שלך "{title}" נדחתה{reason}.'),
        "ar": ("تم رفض الملف", 'تم رفض ملفك "{title}"{reason}.'),
    }),
    "request_fulfilled": Kind("notify_new_materials", True, {
        "en": ("Your request was filled", "The materials you requested for {course} were just added."),
        "he": ("הבקשה שלך מולאה", "החומרים שביקשת לקורס {course} נוספו עכשיו."),
        "ar": ("تمت تلبية طلبك", "تمت إضافة المواد التي طلبتها لمساق {course} للتو."),
    }),
    "material_requested": Kind("notify_new_materials", False, {
        "en": ("Materials requested",
               "A student requested {type_label} for {course}. Upload yours to help out and earn XP!"),
        "he": ("התבקשו חומרים",
               "סטודנט/ית ביקש/ה {type_label} לקורס {course}. העלו את שלכם כדי לעזור ולצבור XP!"),
        "ar": ("طلب مواد",
               "طلب أحد الطلاب {type_label} لمساق {course}. ارفع موادك لتساعد وتكسب نقاط XP!"),
    }),
    "comment_on_upload": Kind("notify_comments", True, {
        "en": ("New comment on your upload", '{name} commented on "{title}": {excerpt}'),
        "he": ("תגובה חדשה על ההעלאה שלך", '{name} הגיב/ה על "{title}": {excerpt}'),
        "ar": ("تعليق جديد على ملفك", 'علّق {name} على "{title}": {excerpt}'),
    }),
    "comment_reply": Kind("notify_comments", True, {
        "en": ("New reply", '{name} replied in the discussion on "{title}": {excerpt}'),
        "he": ("תגובה חדשה בדיון", '{name} השיב/ה בדיון על "{title}": {excerpt}'),
        "ar": ("رد جديد", 'ردّ {name} في النقاش حول "{title}": {excerpt}'),
    }),
    # outcome is a marker ("removed" | "resolved" | "dismissed") turned into
    # words by _localize; note is the staff note, if any.
    "report_outcome": Kind("notify_admin_updates", True, {
        "en": ("Your report was reviewed", 'Thanks for reporting "{title}": {outcome}{note}'),
        "he": ("הדיווח שלך נבדק", 'תודה שדיווחת על "{title}": {outcome}{note}'),
        "ar": ("تمت مراجعة بلاغك", 'شكرًا على الإبلاغ عن "{title}": {outcome}{note}'),
    }),
    "general": Kind("notify_admin_updates", True, {
        "en": ("{title}", "{body}"),
        "he": ("{title}", "{body}"),
        "ar": ("{title}", "{body}"),
    }),
}

# Words that get localized inside the templates above.
WORDS: dict[str, dict[str, str]] = {
    "materials": {"en": "materials", "he": "חומרים", "ar": "مواد"},
    "reason_sep": {"en": ": ", "he": ": ", "ar": ": "},
    "outcome_removed": {"en": "the file was removed.", "he": "הקובץ הוסר.", "ar": "تمت إزالة الملف."},
    "outcome_resolved": {"en": "the issue was fixed.", "he": "הבעיה טופלה.", "ar": "تم حل المشكلة."},
    "outcome_dismissed": {"en": "we reviewed it and left the file as it is.",
                          "he": "בדקנו והשארנו את הקובץ כפי שהוא.",
                          "ar": "راجعناه وأبقينا الملف كما هو."},
    "note_sep": {"en": " Note from the team: ", "he": " הערה מהצוות: ", "ar": " ملاحظة من الفريق: "},
}

# Email chrome, per language.
EMAIL_TEXT: dict[str, dict[str, str]] = {
    "en": {"open": "Open in {brand}", "unsubscribe": "Don't want these emails? Unsubscribe"},
    "he": {"open": "פתיחה ב-{brand}", "unsubscribe": "לא רוצים לקבל את המיילים האלה? להסרה"},
    "ar": {"open": "افتح في {brand}", "unsubscribe": "لا تريد هذه الرسائل؟ إلغاء الاشتراك"},
}


def word(key: str, language: str) -> str:
    return WORDS[key].get(language, WORDS[key]["en"])


def _language(settings: UserSettings) -> str:
    return settings.language if settings.language in LANGUAGES else "en"


def render(kind: str, language: str, params: dict) -> tuple[str, str]:
    """(title, body) for a kind in a language, falling back to English."""
    spec = KINDS[kind]
    title, body = spec.text.get(language, spec.text["en"])
    return title.format(**params), body.format(**params)


def settings_for(session: Session, user_id: UUID) -> UserSettings:
    """The user's settings, or unsaved defaults if they never opened Settings."""
    return session.get(UserSettings, user_id) or UserSettings(user_id=user_id)


def settings_map(session: Session, user_ids: list[UUID]) -> dict[UUID, UserSettings]:
    """Settings for many users in one query (missing rows filled with defaults)."""
    rows = session.exec(select(UserSettings).where(UserSettings.user_id.in_(user_ids))).all() if user_ids else []
    found = {s.user_id: s for s in rows}
    return {uid: found.get(uid) or UserSettings(user_id=uid) for uid in user_ids}


def notify(
    session: Session,
    background_tasks: BackgroundTasks | None,
    user: User,
    kind: str,
    params: dict | None = None,
    link: str | None = None,
    settings: UserSettings | None = None,
) -> UserNotification:
    """
    Adds the in-app notification to the session (the caller commits) and, if
    the kind is emailed and the user's setting allows it, queues the email.

    params fill the kind's templates; per-language words (e.g. "materials")
    are resolved here. Pass settings when you already have them (broadcasts).
    """
    if kind not in KINDS:
        raise ValueError(f"unknown notification kind: {kind}")
    spec = KINDS[kind]
    settings = settings or settings_for(session, user.id)
    language = _language(settings)

    title, body = render(kind, language, _localize(params or {}, language))
    row = UserNotification(user_id=user.id, kind=kind, title=title, message=body, link=link)
    session.add(row)

    if (
        background_tasks is not None
        and spec.email
        and getattr(settings, spec.setting)
        and email_enabled()
    ):
        subject, html, text, unsub = build_email(user.id, spec.setting, language, title, body, link)
        background_tasks.add_task(send_email, user.email, subject, html, text, unsub)

    return row


def names_of(entity) -> dict[str, str]:
    """A catalog name (Major, Course, Lecturer) in every language it has, for
    params: notify() picks the recipient's language, falling back to English."""
    return {"en": entity.name, "he": entity.name_he, "ar": entity.name_ar}


def _localize(params: dict, language: str) -> dict:
    """Turns marker values into words of the recipient's language."""
    out = {k: (v.get(language) or v["en"]) if isinstance(v, dict) else v for k, v in params.items()}
    if out.get("type_label") is None and "type_label" in out:
        out["type_label"] = word("materials", language)
    if "reason" in out:
        out["reason"] = f"{word('reason_sep', language)}{out['reason']}" if out["reason"] else ""
    if "outcome" in out:
        out["outcome"] = word(f"outcome_{out['outcome']}", language)
    if "note" in out:
        out["note"] = f"{word('note_sep', language)}{out['note']}" if out["note"] else ""
    return out


def build_email(user_id: UUID, setting: str, language: str, title: str, body: str,
                link: str | None) -> tuple[str, str, str, str]:
    """(subject, html, text, unsubscribe_url) for one notification email."""
    brand = brand_name()
    chrome = {k: v.replace("{brand}", brand) for k, v in EMAIL_TEXT.get(language, EMAIL_TEXT["en"]).items()}
    unsub = unsubscribe_url(make_unsubscribe_token(user_id, setting))
    open_url = f"{frontend_url()}{link}" if link else frontend_url()
    direction = "rtl" if language in RTL_LANGUAGES else "ltr"
    e = html_lib.escape

    html = f"""<!DOCTYPE html>
<html lang="{language}" dir="{direction}">
<body style="margin:0;padding:24px;background:#f6f7f9;font-family:Arial,Helvetica,sans-serif;color:#111;">
  <div style="max-width:520px;margin:0 auto;background:#fff;border-radius:12px;padding:28px;" dir="{direction}">
    <p style="margin:0 0 4px;font-size:13px;color:#6b7280;">{e(brand)}</p>
    <h1 style="margin:0 0 12px;font-size:20px;">{e(title)}</h1>
    <p style="margin:0 0 24px;font-size:15px;line-height:1.5;">{e(body)}</p>
    <a href="{e(open_url)}" style="display:inline-block;background:#2563eb;color:#fff;text-decoration:none;padding:10px 18px;border-radius:8px;font-size:14px;">{e(chrome["open"])}</a>
  </div>
  <p style="max-width:520px;margin:16px auto 0;font-size:12px;color:#6b7280;text-align:center;">
    <a href="{e(unsub)}" style="color:#6b7280;">{e(chrome["unsubscribe"])}</a>
  </p>
</body>
</html>"""
    text = f"{title}\n\n{body}\n\n{chrome['open']}: {open_url}\n\n{chrome['unsubscribe']}: {unsub}\n"
    return f"{brand}: {title}", html, text, unsub
