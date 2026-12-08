import smtplib
import ssl
from email.message import EmailMessage
from pathlib import Path

from sqlalchemy import func
from sqlalchemy.orm import Session

from ..models import VocabularyWord

SECRETS_FILE = Path(r"D:\港硕教秘\.secrets\email.env")


def load_email_config() -> dict[str, str]:
    config: dict[str, str] = {}
    if SECRETS_FILE.exists():
        for line in SECRETS_FILE.read_text(encoding="utf-8").splitlines():
            if "=" in line:
                key, value = line.split("=", 1)
                config[key.strip()] = value.strip()
    for key in ("SMTP_HOST", "SMTP_PORT", "SMTP_USER", "SMTP_AUTH_CODE", "SMTP_FROM", "REMINDER_TO", "REMINDER_TIME", "APP_URL"):
        if os.environ.get(key):
            config[key] = os.environ[key]
    if not config.get("SMTP_AUTH_CODE"):
        raise RuntimeError("Email configuration is incomplete")
    return config


def daily_counts(db: Session) -> dict[str, int]:
    new_words = (
        db.query(func.count(VocabularyWord.id))
        .filter(VocabularyWord.ignored.is_(False), VocabularyWord.status == "new")
        .scalar()
        or 0
    )
    review_words = (
        db.query(func.count(VocabularyWord.id))
        .filter(
            VocabularyWord.ignored.is_(False),
            VocabularyWord.status.in_(["learning", "review"]),
        )
        .scalar()
        or 0
    )
    weak_words = (
        db.query(func.count(VocabularyWord.id))
        .filter(
            VocabularyWord.ignored.is_(False),
            VocabularyWord.mastery_level < 60,
        )
        .scalar()
        or 0
    )
    return {
        "new_words": int(new_words),
        "review_words": int(review_words),
        "weak_words": int(weak_words),
    }


def send_reminder_email(config: dict[str, str], counts: dict[str, int], app_url: str = "") -> dict[str, str | int]:
    review_url = app_url or config.get("APP_URL") or "http://127.0.0.1:5173/review"
    subject = "港硕教秘 · 今日单词复习"
    text_body = (
        "今天的单词任务已准备好。\n\n"
        f"今日新词：{counts['new_words']} 个\n"
        f"待复习词：{counts['review_words']} 个\n"
        f"薄弱词：{counts['weak_words']} 个\n\n"
        f"开始复习：{review_url}\n\n"
        "如果今天的任务未完成，会自动进入明天的补欠账队列。"
    )
    html_body = f"""
    <div style="font-family:Arial,'Microsoft YaHei',sans-serif;line-height:1.7;color:#1f2937">
      <h2 style="color:#4f46e5">今日单词复习</h2>
      <p>今天的单词任务已准备好。</p>
      <ul>
        <li>今日新词：<strong>{counts['new_words']}</strong> 个</li>
        <li>待复习词：<strong>{counts['review_words']}</strong> 个</li>
        <li>薄弱词：<strong>{counts['weak_words']}</strong> 个</li>
      </ul>
      <p><a href="{review_url}" style="display:inline-block;background:#4f46e5;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none">开始复习</a></p>
      <p style="color:#64748b;font-size:13px">如果今天的任务未完成，会自动进入明天的补欠账队列。</p>
    </div>
    """
    message = EmailMessage()
    message["Subject"] = subject
    message["From"] = config["SMTP_FROM"]
    message["To"] = config["REMINDER_TO"]
    message.set_content(text_body)
    message.add_alternative(html_body, subtype="html")
    context = ssl.create_default_context()
    with smtplib.SMTP_SSL(config["SMTP_HOST"], int(config["SMTP_PORT"]), context=context, timeout=30) as server:
        server.login(config["SMTP_USER"], config["SMTP_AUTH_CODE"])
        server.send_message(message)
    return {"status": "sent", "to": config["REMINDER_TO"], **counts}

def send_daily_reminder(db: Session, app_url: str = "") -> dict[str, str | int]:
    config = load_email_config()
    counts = daily_counts(db)
    review_url = app_url or config.get("APP_URL") or "http://127.0.0.1:5173/review"

    subject = "港硕教秘 · 今日单词复习"
    text_body = (
        "今天的单词任务已准备好。\n\n"
        f"今日新词：{counts['new_words']} 个\n"
        f"待复习词：{counts['review_words']} 个\n"
        f"薄弱词：{counts['weak_words']} 个\n\n"
        f"开始复习：{review_url}\n\n"
        "如果今天的任务未完成，会自动进入明天的补欠账队列。"
    )
    html_body = f"""
    <div style="font-family:Arial,'Microsoft YaHei',sans-serif;line-height:1.7;color:#1f2937">
      <h2 style="color:#4f46e5">今日单词复习</h2>
      <p>今天的单词任务已准备好。</p>
      <ul>
        <li>今日新词：<strong>{counts['new_words']}</strong> 个</li>
        <li>待复习词：<strong>{counts['review_words']}</strong> 个</li>
        <li>薄弱词：<strong>{counts['weak_words']}</strong> 个</li>
      </ul>
      <p><a href="{review_url}" style="display:inline-block;background:#4f46e5;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none">开始复习</a></p>
      <p style="color:#64748b;font-size:13px">如果今天的任务未完成，会自动进入明天的补欠账队列。</p>
    </div>
    """

    message = EmailMessage()
    message["Subject"] = subject
    message["From"] = config["SMTP_FROM"]
    message["To"] = config["REMINDER_TO"]
    message.set_content(text_body)
    message.add_alternative(html_body, subtype="html")

    context = ssl.create_default_context()
    with smtplib.SMTP_SSL(config["SMTP_HOST"], int(config["SMTP_PORT"]), context=context, timeout=30) as server:
        server.login(config["SMTP_USER"], config["SMTP_AUTH_CODE"])
        server.send_message(message)

    return {"status": "sent", "to": config["REMINDER_TO"], **counts}