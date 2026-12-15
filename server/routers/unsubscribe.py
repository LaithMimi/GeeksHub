"""Email unsubscribe links (B4).

GET shows a confirmation page and changes nothing: mail scanners and link
previewers fetch GET URLs, and must not unsubscribe anyone. The page's button
POSTs to the same URL, which is also what RFC 8058 one-click unsubscribe
(the List-Unsubscribe-Post header) sends. No login: the signed token is the
credential, and it can only switch one notification setting off.
"""
import html as html_lib

from fastapi import APIRouter, Depends, Query
from fastapi.responses import HTMLResponse
from sqlmodel import Session

from database import get_session
from models import User, UserSettings
from utils.brand import brand_name
from utils.email import read_unsubscribe_token
from utils.notify import LANGUAGES, RTL_LANGUAGES, settings_for

router = APIRouter(tags=["Email"])

PATH = "/api/v1/email/unsubscribe"

PAGE_TEXT: dict[str, dict[str, str]] = {
    "en": {
        "confirm_title": "Unsubscribe from these emails?",
        "notify_new_materials": "You'll stop getting emails about new materials in your courses.",
        "notify_admin_updates": "You'll stop getting emails about your uploads and reports.",
        "notify_comments": "You'll stop getting emails about replies and comments.",
        "button": "Unsubscribe",
        "done_title": "You're unsubscribed",
        "done_body": "You can turn these emails back on any time in Settings → Notifications.",
        "invalid_title": "This link doesn't work",
        "invalid_body": "It may be incomplete. You can manage emails in Settings → Notifications.",
    },
    "he": {
        "confirm_title": "להפסיק לקבל את המיילים האלה?",
        "notify_new_materials": "לא יישלחו אליך יותר מיילים על חומרים חדשים בקורסים שלך.",
        "notify_admin_updates": "לא יישלחו אליך יותר מיילים על ההעלאות והדיווחים שלך.",
        "notify_comments": "לא יישלחו אליך יותר מיילים על תגובות.",
        "button": "הסרה מרשימת התפוצה",
        "done_title": "הוסרת מרשימת התפוצה",
        "done_body": "אפשר להפעיל את המיילים האלה מחדש בכל זמן בהגדרות ← התראות.",
        "invalid_title": "הקישור הזה לא תקין",
        "invalid_body": "ייתכן שהוא חסר. אפשר לנהל מיילים בהגדרות ← התראות.",
    },
    "ar": {
        "confirm_title": "إلغاء الاشتراك في هذه الرسائل؟",
        "notify_new_materials": "لن تصلك بعد الآن رسائل عن المواد الجديدة في مساقاتك.",
        "notify_admin_updates": "لن تصلك بعد الآن رسائل عن ملفاتك المرفوعة وبلاغاتك.",
        "notify_comments": "لن تصلك بعد الآن رسائل عن الردود والتعليقات.",
        "button": "إلغاء الاشتراك",
        "done_title": "تم إلغاء اشتراكك",
        "done_body": "يمكنك إعادة تفعيل هذه الرسائل في أي وقت من الإعدادات ← الإشعارات.",
        "invalid_title": "هذا الرابط لا يعمل",
        "invalid_body": "قد يكون غير مكتمل. يمكنك إدارة الرسائل من الإعدادات ← الإشعارات.",
    },
}


def _page(language: str, title: str, body: str, form_token: str | None = None, status: int = 200) -> HTMLResponse:
    t = PAGE_TEXT[language]
    e = html_lib.escape
    direction = "rtl" if language in RTL_LANGUAGES else "ltr"
    form = ""
    if form_token is not None:
        form = (
            f'<form method="post" action="{PATH}?token={e(form_token)}">'
            f'<button type="submit" style="background:#2563eb;color:#fff;border:0;border-radius:8px;'
            f'padding:10px 18px;font-size:14px;cursor:pointer;">{e(t["button"])}</button></form>'
        )
    return HTMLResponse(
        status_code=status,
        headers={"Cache-Control": "no-store", "Referrer-Policy": "no-referrer"},
        content=f"""<!DOCTYPE html>
<html lang="{language}" dir="{direction}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>{e(brand_name())}</title></head>
<body style="margin:0;padding:24px;background:#f6f7f9;font-family:Arial,Helvetica,sans-serif;color:#111;">
  <div style="max-width:480px;margin:40px auto;background:#fff;border-radius:12px;padding:28px;">
    <p style="margin:0 0 4px;font-size:13px;color:#6b7280;">{e(brand_name())}</p>
    <h1 style="margin:0 0 12px;font-size:20px;">{e(title)}</h1>
    <p style="margin:0 0 20px;font-size:15px;line-height:1.5;">{e(body)}</p>
    {form}
  </div>
</body>
</html>""",
    )


def _resolve(token: str, session: Session) -> tuple[User, UserSettings, str, str] | None:
    """(user, settings, setting, language) for a valid token whose user still exists."""
    parsed = read_unsubscribe_token(token)
    if not parsed:
        return None
    user_id, setting = parsed
    user = session.get(User, user_id)
    if not user:
        return None
    settings = settings_for(session, user.id)
    language = settings.language if settings.language in LANGUAGES else "en"
    return user, settings, setting, language


def _invalid() -> HTMLResponse:
    t = PAGE_TEXT["en"]
    return _page("en", t["invalid_title"], t["invalid_body"], status=400)


@router.get(PATH, response_class=HTMLResponse)
def unsubscribe_page(token: str = Query(...), session: Session = Depends(get_session)):
    resolved = _resolve(token, session)
    if not resolved:
        return _invalid()
    _, _, setting, language = resolved
    t = PAGE_TEXT[language]
    return _page(language, t["confirm_title"], t[setting], form_token=token)


@router.post(PATH, response_class=HTMLResponse)
def unsubscribe(token: str = Query(...), session: Session = Depends(get_session)):
    resolved = _resolve(token, session)
    if not resolved:
        return _invalid()
    _, settings, setting, language = resolved
    setattr(settings, setting, False)
    session.add(settings)  # also persists a defaults row for users who never opened Settings
    session.commit()
    t = PAGE_TEXT[language]
    return _page(language, t["done_title"], t["done_body"])
