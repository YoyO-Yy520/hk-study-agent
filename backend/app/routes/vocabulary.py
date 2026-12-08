import re
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from .. import models, schemas
from ..database import get_db
from ..services.cloud_sync import push_vocabulary_snapshot
from ..services.email_reminder import send_daily_reminder
from ..services.text_utils import normalize_term
from ..services.vocabulary import extract_vocabulary

router = APIRouter(prefix="/api", tags=["vocabulary"])

REVIEW_INTERVALS = [0, 1, 2, 4, 7, 15, 30, 60, 120, 180]



def word_to_out(word: models.VocabularyWord, db: Session) -> schemas.VocabularyWordOut:
    occurrences = (
        db.query(models.VocabularyOccurrence)
        .filter(models.VocabularyOccurrence.word_id == word.id)
        .order_by(models.VocabularyOccurrence.id)
        .all()
    )
    return schemas.VocabularyWordOut(
        id=word.id,
        term=word.term,
        normalized_term=word.normalized_term,
        term_type=word.term_type,
        part_of_speech=word.part_of_speech,
        phonetic_us=word.phonetic_us,
        phonetic_uk=word.phonetic_uk,
        meaning_zh=word.meaning_zh,
        meaning_en=word.meaning_en,
        example_sentence=word.example_sentence,
        importance=word.importance,
        frequency=word.frequency,
        source_type=word.source_type,
        status=word.status,
        mastery_level=word.mastery_level,
        consecutive_correct=word.consecutive_correct,
        favorite=word.favorite,
        ignored=word.ignored,
        next_review_at=word.next_review_at,
        last_reviewed_at=word.last_reviewed_at,
        occurrences=[
            {
                "id": item.id,
                "lecture_id": item.lecture_id,
                "context": item.context,
                "source_label": item.source_label,
            }
            for item in occurrences
        ],
        created_at=word.created_at,
        updated_at=word.updated_at,
    )


@router.get("/vocabulary", response_model=list[schemas.VocabularyWordOut])
def list_vocabulary(
    lecture_id: int | None = None,
    course_id: int | None = None,
    favorite: bool | None = None,
    status: str | None = None,
    q: str | None = None,
    limit: int = Query(200, ge=1, le=1000),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
):
    query = db.query(models.VocabularyWord).filter(models.VocabularyWord.ignored.is_(False))
    if lecture_id is not None or course_id is not None:
        query = query.join(
            models.VocabularyOccurrence,
            models.VocabularyOccurrence.word_id == models.VocabularyWord.id,
        )
    if lecture_id is not None:
        query = query.filter(models.VocabularyOccurrence.lecture_id == lecture_id)
    if course_id is not None:
        query = query.join(models.Lecture, models.Lecture.id == models.VocabularyOccurrence.lecture_id)
        query = query.filter(models.Lecture.course_id == course_id)
    if favorite is not None:
        query = query.filter(models.VocabularyWord.favorite == favorite)
    if status:
        query = query.filter(models.VocabularyWord.status == status)
    if q:
        like = f"%{q.strip()}%"
        query = query.filter(models.VocabularyWord.term.ilike(like))
    words = query.distinct().order_by(models.VocabularyWord.importance.desc(), models.VocabularyWord.term).offset(offset).limit(limit).all()
    return [word_to_out(word, db) for word in words]


@router.get("/vocabulary/daily")
def daily_vocabulary(new_limit: int = Query(100, ge=1, le=300), db: Session = Depends(get_db)):
    now = datetime.now(timezone.utc)
    day_start = now.replace(hour=0, minute=0, second=0, microsecond=0)

    backlog_query = (
        db.query(models.VocabularyWord)
        .filter(
            models.VocabularyWord.ignored.is_(False),
            models.VocabularyWord.status.in_(["learning", "review"]),
            models.VocabularyWord.consecutive_correct > 0,
            models.VocabularyWord.consecutive_correct < 3,
            models.VocabularyWord.last_reviewed_at.isnot(None),
            models.VocabularyWord.last_reviewed_at < day_start,
        )
        .order_by(models.VocabularyWord.importance.desc(), models.VocabularyWord.mastery_level)
    )
    backlog = backlog_query.all()
    backlog_ids = {word.id for word in backlog}

    due_query = (
        db.query(models.VocabularyWord)
        .filter(
            models.VocabularyWord.ignored.is_(False),
            models.VocabularyWord.status.in_(["learning", "review"]),
            models.VocabularyWord.next_review_at.isnot(None),
            models.VocabularyWord.next_review_at <= now,
        )
        .order_by(models.VocabularyWord.next_review_at, models.VocabularyWord.importance.desc())
    )
    due = [word for word in due_query.all() if word.id not in backlog_ids]
    due_ids = {word.id for word in due}

    new_query = (
        db.query(models.VocabularyWord)
        .filter(
            models.VocabularyWord.ignored.is_(False),
            models.VocabularyWord.status == "new",
        )
    )
    if backlog_ids or due_ids:
        new_query = new_query.filter(~models.VocabularyWord.id.in_(backlog_ids | due_ids))
    new_words = (
        new_query
        .order_by(models.VocabularyWord.importance.desc(), models.VocabularyWord.frequency.desc(), models.VocabularyWord.id)
        .limit(new_limit)
        .all()
    )

    return {
        "generated_at": now.isoformat(),
        "counts": {
            "backlog": len(backlog),
            "due_review": len(due),
            "new_words": len(new_words),
        },
        "backlog": [word_to_out(word, db) for word in backlog],
        "due_review": [word_to_out(word, db) for word in due],
        "new_words": [word_to_out(word, db) for word in new_words],
    }

@router.get("/vocabulary/{word_id}", response_model=schemas.VocabularyWordOut)
def get_vocabulary_word(word_id: int, db: Session = Depends(get_db)):
    word = db.get(models.VocabularyWord, word_id)
    if not word:
        raise HTTPException(status_code=404, detail="Vocabulary word not found")
    return word_to_out(word, db)


@router.post("/vocabulary", response_model=schemas.VocabularyWordOut)
def create_vocabulary_word(payload: schemas.VocabularyWordCreate, db: Session = Depends(get_db)):
    normalized = normalize_term(payload.term)
    if not normalized:
        raise HTTPException(status_code=400, detail="Invalid term")
    word = db.query(models.VocabularyWord).filter(models.VocabularyWord.normalized_term == normalized).first()
    if word:
        return word_to_out(word, db)
    word = models.VocabularyWord(
        term=payload.term.strip(),
        normalized_term=normalized,
        term_type=payload.term_type,
        part_of_speech=payload.part_of_speech,
        phonetic_us=payload.phonetic_us,
        phonetic_uk=payload.phonetic_uk,
        meaning_zh=payload.meaning_zh,
        meaning_en=payload.meaning_en,
        example_sentence=payload.example_sentence,
        source_type=payload.source_type,
        importance=payload.importance,
    )
    db.add(word)
    db.commit()
    db.refresh(word)
    return word_to_out(word, db)


@router.patch("/vocabulary/{word_id}", response_model=schemas.VocabularyWordOut)
def update_vocabulary_word(word_id: int, payload: schemas.VocabularyWordUpdate, db: Session = Depends(get_db)):
    word = db.get(models.VocabularyWord, word_id)
    if not word:
        raise HTTPException(status_code=404, detail="Vocabulary word not found")
    values = payload.model_dump(exclude_unset=True)
    if "term" in values and values["term"]:
        values["normalized_term"] = normalize_term(values["term"])
    for key, value in values.items():
        setattr(word, key, value)
    db.commit()
    db.refresh(word)
    return word_to_out(word, db)


@router.delete("/vocabulary/{word_id}")
def delete_vocabulary_word(word_id: int, db: Session = Depends(get_db)):
    word = db.get(models.VocabularyWord, word_id)
    if not word:
        raise HTTPException(status_code=404, detail="Vocabulary word not found")
    db.delete(word)
    db.commit()
    return {"ok": True}


@router.post("/vocabulary/{word_id}/reviews", response_model=schemas.VocabularyWordOut)
def review_vocabulary_word(word_id: int, payload: schemas.VocabularyReviewCreate, db: Session = Depends(get_db)):
    word = db.get(models.VocabularyWord, word_id)
    if not word:
        raise HTTPException(status_code=404, detail="Vocabulary word not found")

    review = models.VocabularyReview(
        word_id=word.id,
        question_type=payload.question_type,
        correct=payload.correct,
        self_rating=payload.self_rating,
        response_ms=payload.response_ms,
    )
    db.add(review)

    now = datetime.now(timezone.utc)
    word.last_reviewed_at = now
    if payload.correct:
        word.consecutive_correct += 1
        word.mastery_level = min(100, word.mastery_level + 10)
    else:
        word.consecutive_correct = 0
        word.mastery_level = max(0, word.mastery_level - 15)
        word.status = "review"

    if word.consecutive_correct >= 3:
        word.status = "mastered"
        interval_index = min(len(REVIEW_INTERVALS) - 1, word.mastery_level // 10)
        word.next_review_at = now + timedelta(days=REVIEW_INTERVALS[interval_index])
    else:
        if word.status == "new":
            word.status = "learning"
        word.next_review_at = now + timedelta(hours=6 if word.consecutive_correct == 0 else 24)

    db.commit()
    db.refresh(word)
    try:
        push_vocabulary_snapshot(db)
    except Exception:
        pass
    return word_to_out(word, db)


@router.get("/vocabulary/{word_id}/reviews", response_model=list[schemas.VocabularyReviewOut])
def list_vocabulary_reviews(word_id: int, limit: int = Query(100, ge=1, le=500), db: Session = Depends(get_db)):
    if not db.get(models.VocabularyWord, word_id):
        raise HTTPException(status_code=404, detail="Vocabulary word not found")
    return (
        db.query(models.VocabularyReview)
        .filter(models.VocabularyReview.word_id == word_id)
        .order_by(models.VocabularyReview.reviewed_at.desc())
        .limit(limit)
        .all()
    )

@router.post("/lectures/{lecture_id}/vocabulary/extract")
def extract_lecture_vocabulary(lecture_id: int, force: bool = False, db: Session = Depends(get_db)):
    try:
        module = extract_vocabulary(db, lecture_id, force=force)
        return {"status": module.status, "content": module.content, "error": module.error}
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))

@router.post("/reminders/send")
def send_reminder_now(app_url: str = "", db: Session = Depends(get_db)):
    try:
        return send_daily_reminder(db, app_url=app_url)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))

@router.post("/cloud-sync/push")
def push_cloud_sync(db: Session = Depends(get_db)):
    try:
        return push_vocabulary_snapshot(db)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))
