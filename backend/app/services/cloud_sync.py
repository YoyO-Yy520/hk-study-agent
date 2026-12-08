import json
import os
from datetime import datetime, timezone
from pathlib import Path
from urllib import request

from sqlalchemy.orm import Session

from ..models import VocabularyOccurrence, VocabularyReview, VocabularyWord

SECRETS_FILE = Path(r"D:\港硕教秘\.secrets\cloud.env")


def load_cloud_config() -> dict[str, str]:
    config: dict[str, str] = {}
    if SECRETS_FILE.exists():
        for line in SECRETS_FILE.read_text(encoding="utf-8").splitlines():
            if "=" in line:
                key, value = line.split("=", 1)
                config[key.strip()] = value.strip()
    for key in ("SUPABASE_URL", "SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_USER_KEY"):
        if os.environ.get(key):
            config[key] = os.environ[key]
    if not config.get("SUPABASE_USER_KEY"):
        raise RuntimeError("Cloud sync is not configured")
    return config


def build_vocabulary_snapshot(db: Session) -> dict:
    words = db.query(VocabularyWord).filter(VocabularyWord.ignored.is_(False)).all()
    reviews = db.query(VocabularyReview).order_by(VocabularyReview.id.desc()).limit(5000).all()
    payload = {
        "version": 1,
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "words": [
            {
                "id": word.id,
                "term": word.term,
                "normalized_term": word.normalized_term,
                "term_type": word.term_type,
                "part_of_speech": word.part_of_speech,
                "phonetic_us": word.phonetic_us,
                "phonetic_uk": word.phonetic_uk,
                "meaning_zh": word.meaning_zh,
                "meaning_en": word.meaning_en,
                "example_sentence": word.example_sentence,
                "importance": word.importance,
                "frequency": word.frequency,
                "source_type": word.source_type,
                "status": word.status,
                "mastery_level": word.mastery_level,
                "consecutive_correct": word.consecutive_correct,
                "favorite": word.favorite,
                "next_review_at": word.next_review_at.isoformat() if word.next_review_at else None,
                "last_reviewed_at": word.last_reviewed_at.isoformat() if word.last_reviewed_at else None,
                "occurrences": [
                    {
                        "lecture_id": item.lecture_id,
                        "context": item.context,
                        "source_label": item.source_label,
                    }
                    for item in db.query(VocabularyOccurrence)
                    .filter(VocabularyOccurrence.word_id == word.id)
                    .all()
                ],
            }
            for word in words
        ],
        "recent_reviews": [
            {
                "word_id": review.word_id,
                "question_type": review.question_type,
                "correct": review.correct,
                "self_rating": review.self_rating,
                "response_ms": review.response_ms,
                "reviewed_at": review.reviewed_at.isoformat() if review.reviewed_at else None,
            }
            for review in reviews
        ],
    }
    return payload


def push_vocabulary_snapshot(db: Session) -> dict:
    config = load_cloud_config()
    url = config.get("SUPABASE_URL", "").rstrip("/")
    service_key = config.get("SUPABASE_SERVICE_ROLE_KEY", "")
    user_key = config.get("SUPABASE_USER_KEY", "")
    if not url or not service_key or not user_key:
        raise RuntimeError("Supabase cloud configuration is incomplete")

    payload = build_vocabulary_snapshot(db)
    body = json.dumps({"user_key": user_key, "payload": payload}, ensure_ascii=False).encode("utf-8")
    req = request.Request(
        f"{url}/rest/v1/vocabulary_snapshots?on_conflict=user_key",
        data=body,
        method="POST",
        headers={
            "apikey": service_key,
            "Authorization": f"Bearer {service_key}",
            "Content-Type": "application/json",
            "Prefer": "resolution=merge-duplicates,return=minimal",
        },
    )
    with request.urlopen(req, timeout=60) as response:
        return {"status": response.status, "words": len(payload["words"])}