import hashlib
import json

from sqlalchemy import func
from sqlalchemy.orm import Session

from ..models import Lecture, Module, VocabularyOccurrence, VocabularyWord, dump_json
from ..services.llm import SYSTEM_TEACHER, generate_text
from ..services.study import build_lecture_context
from ..services.text_utils import normalize_term, simplify_chinese


VOCABULARY_PROMPT = """
请从这堂课的全部资料中提取适合香港硕士留学生学习的英文词汇、短语、缩写和专业术语。

优先提取：
1. 雅思高频词和学术英语词汇
2. 研究生阶段常用词汇
3. 应用心理学、社会科学研究方法、论文写作相关术语
4. 老师反复强调、可能考查或影响理解的重点词
5. 专业短语和缩写，例如 social research、aging in place、OLE、MPhil

不要只提取开头内容，必须覆盖整堂课，并输出 JSON 数组，不要 Markdown。
每一项格式如下：
{"term":"英文单词或短语","term_type":"word|phrase|acronym","part_of_speech":"词性","phonetic_us":"美式音标，不确定可留空","phonetic_uk":"英式音标，不确定可留空","meaning_zh":"中文释义","meaning_en":"英文释义","example_sentence":"英文例句","context":"课堂中的原文上下文","importance":1到5的整数}

要求：
- 最多 60 项，优先保留真正需要掌握的词。
- 同一个词只输出一次。
- importance=5 表示本课核心重点词，importance=1 表示一般了解词。
"""


def _extract_json_array(text: str) -> str:
    start = text.find("[")
    if start == -1:
        return text
    depth = 0
    in_string = False
    escape = False
    for index in range(start, len(text)):
        char = text[index]
        if escape:
            escape = False
            continue
        if char == "\\":
            escape = True
            continue
        if char == '"':
            in_string = not in_string
            continue
        if in_string:
            continue
        if char == "[":
            depth += 1
        elif char == "]":
            depth -= 1
            if depth == 0:
                return text[start:index + 1]
    return text[start:]


def _parse_vocabulary_json(raw: str) -> list[dict]:
    text = raw.strip()
    if text.startswith("```"):
        text = text.strip("`")
        if text.lower().startswith("json"):
            text = text[4:].strip()
    text = _extract_json_array(text)
    candidates = [text, text.replace("，", ",").replace("：", ":").replace("“", '"').replace("”", '"')]
    for candidate in candidates:
        try:
            data = json.loads(candidate, strict=False)
            if isinstance(data, list):
                return data
            if isinstance(data, dict):
                for key in ("items", "vocabulary", "words", "data"):
                    value = data.get(key)
                    if isinstance(value, list):
                        return value
        except json.JSONDecodeError:
            continue
    return []


def _context_hash(context: str) -> str:
    return hashlib.sha1(context.strip().encode("utf-8", errors="ignore")).hexdigest()


def _update_frequency(db: Session, word: VocabularyWord) -> None:
    frequency = (
        db.query(func.count(func.distinct(VocabularyOccurrence.lecture_id)))
        .filter(VocabularyOccurrence.word_id == word.id)
        .scalar()
        or 0
    )
    word.frequency = int(frequency)
    if frequency >= 3:
        word.importance = 5
    elif frequency == 2:
        word.importance = max(word.importance, 4)
    db.commit()


def extract_vocabulary(db: Session, lecture_id: int, force: bool = False) -> Module:
    lecture = db.get(Lecture, lecture_id)
    if not lecture:
        raise ValueError("Lecture not found")

    existing_module = (
        db.query(Module)
        .filter(Module.lecture_id == lecture_id, Module.module_type == "vocabulary_extraction")
        .first()
    )
    existing_count = (
        db.query(func.count(VocabularyOccurrence.id))
        .filter(VocabularyOccurrence.lecture_id == lecture_id)
        .scalar()
        or 0
    )
    if existing_count and not force:
        if existing_module:
            return existing_module
        existing_module = Module(
            lecture_id=lecture_id,
            module_type="vocabulary_extraction",
            title="词汇提取",
            content=dump_json({"count": existing_count}),
            status="completed",
        )
        db.add(existing_module)
        db.commit()
        db.refresh(existing_module)
        return existing_module

    if not existing_module:
        existing_module = Module(
            lecture_id=lecture_id,
            module_type="vocabulary_extraction",
            title="词汇提取",
            status="running",
        )
        db.add(existing_module)
    else:
        existing_module.status = "running"
        existing_module.error = ""
    db.commit()
    db.refresh(existing_module)

    try:
        context = build_lecture_context(db, lecture, max_chars=80000)
        user = f"以下是课程资料。\n\n{context}\n\n{VOCABULARY_PROMPT}"
        raw, _ = generate_text(db, user, system=SYSTEM_TEACHER, max_tokens=12000)
        items = _parse_vocabulary_json(raw)
        if not items:
            raise RuntimeError("Vocabulary extraction returned invalid JSON")

        source_label = f"{lecture.course.name} · 第{lecture.week_number}周 · {lecture.title}"
        created = 0
        for item in items[:60]:
            term = simplify_chinese(str(item.get("term", "")).strip())
            normalized = normalize_term(term)
            if not normalized:
                continue

            word = (
                db.query(VocabularyWord)
                .filter(VocabularyWord.normalized_term == normalized)
                .first()
            )
            if not word:
                word = VocabularyWord(
                    term=term,
                    normalized_term=normalized,
                    term_type=str(item.get("term_type") or "word"),
                    part_of_speech=str(item.get("part_of_speech") or ""),
                    phonetic_us=str(item.get("phonetic_us") or ""),
                    phonetic_uk=str(item.get("phonetic_uk") or ""),
                    meaning_zh=simplify_chinese(str(item.get("meaning_zh") or "")),
                    meaning_en=str(item.get("meaning_en") or ""),
                    example_sentence=str(item.get("example_sentence") or ""),
                    importance=max(1, min(5, int(item.get("importance") or 1))),
                    source_type="auto",
                )
                db.add(word)
                db.commit()
                db.refresh(word)
                created += 1
            else:
                if not word.meaning_zh:
                    word.meaning_zh = simplify_chinese(str(item.get("meaning_zh") or ""))
                if not word.meaning_en:
                    word.meaning_en = str(item.get("meaning_en") or "")
                if not word.example_sentence:
                    word.example_sentence = str(item.get("example_sentence") or "")
                word.importance = max(word.importance, max(1, min(5, int(item.get("importance") or 1))))
                db.commit()

            context_text = str(item.get("context") or item.get("example_sentence") or "").strip()
            context_digest = _context_hash(context_text or term)
            occurrence = (
                db.query(VocabularyOccurrence)
                .filter(
                    VocabularyOccurrence.word_id == word.id,
                    VocabularyOccurrence.lecture_id == lecture_id,
                    VocabularyOccurrence.context_hash == context_digest,
                )
                .first()
            )
            if not occurrence:
                db.add(
                    VocabularyOccurrence(
                        word_id=word.id,
                        lecture_id=lecture_id,
                        context=context_text,
                        context_hash=context_digest,
                        source_label=source_label,
                    )
                )
                db.commit()

            _update_frequency(db, word)

        try:
            from .cloud_sync import push_vocabulary_snapshot

            push_vocabulary_snapshot(db)
        except Exception:
            pass

        total = (
            db.query(func.count(VocabularyOccurrence.id))
            .filter(VocabularyOccurrence.lecture_id == lecture_id)
            .scalar()
            or 0
        )
        existing_module.content = dump_json({"count": int(total), "created": created})
        existing_module.status = "completed"
        existing_module.error = ""
        db.commit()
        db.refresh(existing_module)
        return existing_module
    except Exception as exc:
        existing_module.status = "failed"
        existing_module.error = str(exc)
        db.commit()
        raise