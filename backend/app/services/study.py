import hashlib
import json

from sqlalchemy.orm import Session

from ..models import Asset, ChatMessage, Course, Lecture, Module, Transcript, dump_json, load_json
from .document_parser import extract_document
from .llm import SYSTEM_TEACHER, generate_text
from .storage import asset_path


MODULE_TYPES = {
    "teacher_explanation": "老师讲解",
    "structured_notes": "结构化笔记",
    "concept_list": "概念清单",
    "review_questions": "复习题",
    "exam_points": "考试重点",
    "mind_map": "思维导图",
    "interactive_quiz": "互动问答",
}

MODULE_PROMPTS = {
    "teacher_explanation": "请用普通话系统讲清楚这堂课。先给整体框架，再拆解核心概念，并结合应用心理学案例。保留粤语或英文术语，并解释中文意思。",
    "structured_notes": "请把本课内容整理成结构清晰的 Markdown 笔记，包含标题层级、关键概念、要点、案例和总结。",
    "concept_list": "请列出本课核心概念清单。每个概念给出中文名称、英文/粤语术语、简洁定义和一个例子。",
    "review_questions": "请生成中英对照复习题，包含客观题、简答题和至少 6 道带生活例子的英文论述题。",
    "exam_points": "请整理本课考试重点和答题逻辑，按重要程度分级，并说明可能的考查方式。",
    "mind_map": "请生成本课思维导图，使用 Markdown 无序列表结构，层级不超过四层，节点简洁。",
}


REVIEW_QUESTIONS_CORE_PROMPT = """请根据这堂课的完整内容生成中英对照复习题的客观题和简答题部分。

要求：
1. 使用 Markdown。
2. 依次生成三个部分：
   - Section A: Multiple Choice（8 道选择题）
   - Section B: Key Terms（6 道名词解释）
   - Section C: Short Answer（6 道简答题）
3. 每道题先写英文题目，下一行附中文翻译。
4. 每道题或参考答案的英文内容优先；参考答案先写英文，再附中文翻译。
5. 每题附课程依据。
6. 覆盖整节课，不能只集中在开头。
7. 语言直接、清楚，减少生僻词和复杂从句。
"""


REVIEW_QUESTIONS_ESSAY_PROMPT = """请根据这堂课的完整内容生成 6 道中英对照英文论述题。

要求：
1. 使用 Markdown，标题为 Section D: Essay Questions（论述题）。
2. 每道题必须严格包含以下小节，不能省略：
   - Question (English)
   - 题目中文翻译
   - Reference Answer (English)
   - 参考答案中文翻译
   - Real-life Examples / 生活例子
   - 课程依据
3. 英文参考答案为 180 到 260 词，结构包含 thesis、至少两个 supporting arguments 和 conclusion。
4. 英文参考答案下方必须提供完整、对应、通顺的中文翻译，不能只翻译摘要。
5. 每题至少包含两个具体生活例子，每个例子都要英文一行、中文一行。
6. 英文答案使用简单、口语化的高频词。短句优先，避免生僻词、复杂从句和名词堆叠。
7. 课程必要术语可以保留，但第一次出现时要给出简单英文解释和中文意思。
"""


INTERACTIVE_QUIZ_CHOICE_PROMPT = """请根据这堂课的完整内容生成 8 道中英对照选择题。

要求：
1. 返回 JSON 数组，不要 Markdown。
2. 每道题格式如下：
{"type":"choice","question_kind":"choice","question_en":"English question","question_zh":"题干中文翻译","options":["English option A","English option B","English option C","English option D"],"options_zh":["选项A中文翻译","选项B中文翻译","选项C中文翻译","选项D中文翻译"],"correct_index":数字,"answer_en":"English reference answer","answer_zh":"参考答案中文翻译","explanation_en":"English explanation","explanation_zh":"解析中文翻译","source":"依据来源或时间点"}
3. 每题必须有 4 个英文选项、4 个中文选项翻译和 correct_index。
4. 题目、选项和解析都要中英对照。
5. 覆盖整节课，不能只集中在开头。
"""


INTERACTIVE_QUIZ_ESSAY_PROMPT = """请根据这堂课的完整内容生成 5 道中英对照 essay 论述题。

要求：
1. 返回 JSON 数组，不要 Markdown。
2. 每道题格式如下：
{"type":"qa","question_kind":"essay","question_en":"English question","question_zh":"题干中文翻译","options":[],"options_zh":[],"correct_index":-1,"answer_en":"English reference answer","answer_zh":"参考答案中文翻译","life_examples":[{"example_en":"A concrete real-life example in English","example_zh":"对应生活例子的中文翻译"}],"explanation_en":"English explanation","explanation_zh":"解析中文翻译","source":"依据来源或时间点"}
3. 必须正好返回 5 道题，全部 question_kind 为 essay。
4. 每题 answer_en 为 180 到 260 词，结构包含 thesis、至少两个 supporting arguments 和 conclusion。
5. 每题至少包含两个具体生活例子，并中英对照。
6. answer_en 使用简单、口语化的高频英文。短句优先，避免生僻词、复杂从句和名词堆叠。课程必要术语可以保留，但要用简单英文解释，并在 answer_zh 中写清中文意思。
7. 覆盖整节课，不能只集中在开头。
"""


INTERACTIVE_QUIZ_SHORT_PROMPT = """请根据这堂课的完整内容生成 2 道中英对照题，用于补充简答或案例分析。

要求：
1. 返回 JSON 数组，不要 Markdown。
2. 每道题格式如下：
{"type":"qa","question_kind":"short_answer"|"case_analysis","question_en":"English question","question_zh":"题干中文翻译","options":[],"options_zh":[],"correct_index":-1,"answer_en":"English reference answer","answer_zh":"参考答案中文翻译","life_examples":[{"example_en":"A concrete real-life example in English","example_zh":"对应生活例子的中文翻译"}],"explanation_en":"English explanation","explanation_zh":"解析中文翻译","source":"依据来源或时间点"}
3. 必须正好返回 2 道题，不要生成 essay。
4. 题目和答案中英对照，使用简单、直接、高频的英文。
5. 如果题目是案例型，至少包含两个生活例子；简答题至少包含一个例子。
6. 覆盖课程重点并附依据。
"""


def _stable_seed(*parts: object) -> int:
    value = "|".join(str(part) for part in parts)
    return int(hashlib.sha256(value.encode("utf-8")).hexdigest()[:8], 16)


def _looks_complete_text(text: str) -> bool:
    stripped = (text or "").strip()
    return bool(stripped) and stripped[-1] in ".!?。！？）)]"


def _review_questions_complete(content: str) -> bool:
    text = (content or "").strip()
    if len(text) < 12000:
        return False
    if "Section D" not in text and "论述题" not in text:
        return False
    if text.count("课程依据") < 18:
        return False
    essay_section = text.split("Section D", 1)[-1]
    if essay_section.count("参考答案中文翻译") < 6:
        return False
    if essay_section.count("生活例子") < 6:
        return False
    lines = [line.strip() for line in text.splitlines() if line.strip()]
    return _looks_complete_text(lines[-1] if lines else "")


def _interactive_quiz_complete(content: str) -> bool:
    questions = _parse_quiz_json(content)
    if len(questions) != 15:
        return False
    choices = [item for item in questions if item.get("type") == "choice"]
    essays = [item for item in questions if item.get("question_kind") == "essay"]
    qa = [item for item in questions if item.get("type") == "qa"]
    if len(choices) != 8 or len(essays) != 5 or len(qa) != 7:
        return False
    for item in questions:
        if not all(str(item.get(field) or "").strip() for field in ("question_en", "question_zh", "answer_en", "answer_zh")):
            return False
    for item in choices:
        if len(item.get("options") or []) != 4 or len(item.get("options_zh") or []) != 4:
            return False
    for item in essays:
        answer = str(item.get("answer_en") or "").strip()
        if len(answer.split()) < 150 or len(item.get("life_examples") or []) < 2:
            return False
        if any(
            not str(example.get("example_en") or "").strip()
            or not str(example.get("example_zh") or "").strip()
            for example in item.get("life_examples") or []
        ):
            return False
        if not _looks_complete_text(answer):
            return False
    return all(str(item.get("answer_en") or "").strip() for item in qa)


def _cache_asset(db: Session, asset: Asset) -> str:
    if asset.extracted_text:
        return asset.extracted_text
    if asset.kind not in {"document", "image"}:
        return ""
    path = asset_path(asset.lecture_id, asset.stored_name)
    result = extract_document(str(path), asset.kind)
    text = result.get("text", "")
    asset.extracted_text = text
    asset.extracted_json = dump_json(result.get("pages", []))
    db.commit()
    return text


def build_lecture_context(db: Session, lecture: Lecture, max_chars: int = 140000) -> str:
    parts = [f"课程：{lecture.course.name}", f"第 {lecture.week_number} 周：{lecture.title}"]
    transcript = db.query(Transcript).filter(Transcript.lecture_id == lecture.id).first()
    if transcript and transcript.original_text:
        parts.append("课堂逐字稿：\n" + transcript.original_text)
    if transcript and transcript.translated_text:
        parts.append("课堂逐字稿中文翻译：\n" + transcript.translated_text)

    assets = (
        db.query(Asset)
        .filter(Asset.lecture_id == lecture.id, Asset.kind.in_(["document", "image"]))
        .order_by(Asset.sort_order, Asset.id)
        .all()
    )
    for asset in assets:
        text = _cache_asset(db, asset)
        if text:
            parts.append(f"资料《{asset.original_name}》：\n{text}")

    context = "\n\n".join(parts)
    if len(context) > max_chars:
        context = context[:max_chars] + "\n...[内容过长已截断]"
    return context


def build_course_context(db: Session, course: Course, max_chars: int = 220000) -> str:
    parts = [f"课程：{course.name}", f"课程代码：{course.code}", f"课程说明：{course.description}"]
    lectures = (
        db.query(Lecture)
        .filter(Lecture.course_id == course.id)
        .order_by(Lecture.week_number, Lecture.id)
        .all()
    )
    for lecture in lectures:
        parts.append(build_lecture_context(db, lecture, max_chars=70000))
    context = "\n\n".join(parts)
    if len(context) > max_chars:
        context = context[:max_chars] + "\n...[内容过长已截断]"
    return context


def generate_module(db: Session, lecture_id: int, module_type: str, force: bool = False) -> Module:
    if module_type not in MODULE_TYPES:
        raise ValueError("Unknown module type")
    lecture = db.get(Lecture, lecture_id)
    if not lecture:
        raise ValueError("Lecture not found")

    if module_type == "interactive_quiz":
        return generate_interactive_quiz(db, lecture_id, force=force)
    if module_type == "review_questions":
        return generate_review_questions(db, lecture_id, force=force)

    existing = (
        db.query(Module)
        .filter(Module.lecture_id == lecture_id, Module.module_type == module_type)
        .first()
    )
    if existing and existing.status in {"completed", "running"} and not force:
        return existing

    if not existing:
        existing = Module(
            lecture_id=lecture_id,
            module_type=module_type,
            title=MODULE_TYPES[module_type],
            status="running",
        )
        db.add(existing)
    else:
        existing.status = "running"
        existing.error = ""
    db.commit()
    db.refresh(existing)

    try:
        context = build_lecture_context(db, lecture)
        prompt = MODULE_PROMPTS[module_type]
        user = f"以下是课程资料。\n\n{context}\n\n{prompt}\n请输出完整、结构清晰的内容。"
        content, sources = generate_text(
            db,
            user,
            system=SYSTEM_TEACHER,
            temperature=0,
            seed=_stable_seed(lecture_id, module_type),
        )
        existing.content = content
        existing.sources_json = dump_json(sources)
        existing.status = "completed"
        existing.error = ""
        db.commit()
        db.refresh(existing)
        return existing
    except Exception as exc:
        existing.status = "failed"
        existing.error = str(exc)
        db.commit()
        raise

def generate_review_questions(db: Session, lecture_id: int, force: bool = False) -> Module:
    lecture = db.get(Lecture, lecture_id)
    if not lecture:
        raise ValueError("Lecture not found")

    existing = (
        db.query(Module)
        .filter(Module.lecture_id == lecture_id, Module.module_type == "review_questions")
        .first()
    )
    if (
        existing
        and existing.status == "completed"
        and _review_questions_complete(existing.content or "")
    ):
        return existing
    if existing and existing.status == "running" and not force:
        return existing

    if not existing:
        existing = Module(
            lecture_id=lecture_id,
            module_type="review_questions",
            title=MODULE_TYPES["review_questions"],
            status="running",
        )
        db.add(existing)
    else:
        existing.status = "running"
        existing.error = ""
    db.commit()
    db.refresh(existing)

    try:
        context = build_lecture_context(db, lecture, max_chars=100000)
        core_user = f"以下是课程资料。\n\n{context}\n\n{REVIEW_QUESTIONS_CORE_PROMPT}"
        core, _ = generate_text(
            db,
            core_user,
            system=SYSTEM_TEACHER,
            max_tokens=10000,
            temperature=0,
            seed=_stable_seed(lecture_id, "review_core"),
        )
        essay_user = f"以下是课程资料。\n\n{context}\n\n{REVIEW_QUESTIONS_ESSAY_PROMPT}"
        essays, _ = generate_text(
            db,
            essay_user,
            system=SYSTEM_TEACHER,
            max_tokens=12000,
            temperature=0,
            seed=_stable_seed(lecture_id, "review_essays"),
        )
        if not core.strip() or not essays.strip():
            raise RuntimeError("Review question generation returned incomplete content")
        existing.content = f"{core.strip()}\n\n---\n\n{essays.strip()}"
        existing.sources_json = "[]"
        existing.status = "completed"
        existing.error = ""
        db.commit()
        db.refresh(existing)
        return existing
    except Exception as exc:
        existing.status = "failed"
        existing.error = str(exc)
        db.commit()
        raise


def generate_interactive_quiz(db: Session, lecture_id: int, force: bool = False) -> Module:
    lecture = db.get(Lecture, lecture_id)
    if not lecture:
        raise ValueError("Lecture not found")

    existing = (
        db.query(Module)
        .filter(Module.lecture_id == lecture_id, Module.module_type == "interactive_quiz")
        .first()
    )
    if (
        existing
        and existing.status == "completed"
        and _interactive_quiz_complete(existing.content or "")
    ):
        return existing
    if existing and existing.status == "running" and not force:
        return existing

    if not existing:
        existing = Module(
            lecture_id=lecture_id,
            module_type="interactive_quiz",
            title=MODULE_TYPES["interactive_quiz"],
            status="running",
        )
        db.add(existing)
    else:
        existing.status = "running"
        existing.error = ""
    db.commit()
    db.refresh(existing)

    try:
        context = build_lecture_context(db, lecture, max_chars=100000)
        choice_user = f"以下是课程资料。\n\n{context}\n\n{INTERACTIVE_QUIZ_CHOICE_PROMPT}"
        choice_raw, _ = generate_text(
            db,
            choice_user,
            system=SYSTEM_TEACHER,
            max_tokens=10000,
            temperature=0,
            seed=_stable_seed(lecture_id, "quiz_choices"),
        )
        essay_user = f"以下是课程资料。\n\n{context}\n\n{INTERACTIVE_QUIZ_ESSAY_PROMPT}"
        essay_raw, _ = generate_text(
            db,
            essay_user,
            system=SYSTEM_TEACHER,
            max_tokens=10000,
            temperature=0,
            seed=_stable_seed(lecture_id, "quiz_essays"),
        )
        short_user = f"以下是课程资料。\n\n{context}\n\n{INTERACTIVE_QUIZ_SHORT_PROMPT}"
        short_raw, _ = generate_text(
            db,
            short_user,
            system=SYSTEM_TEACHER,
            max_tokens=5000,
            temperature=0,
            seed=_stable_seed(lecture_id, "quiz_short"),
        )
        choice_questions = _parse_quiz_json(choice_raw)
        essay_questions = _parse_quiz_json(essay_raw)
        short_questions = _parse_quiz_json(short_raw)
        questions = [*choice_questions, *essay_questions, *short_questions]
        if len(choice_questions) != 8 or len(essay_questions) != 5 or len(short_questions) != 2:
            raise RuntimeError(
                "Quiz generation returned incomplete JSON: "
                f"choices={len(choice_questions)}, essays={len(essay_questions)}, short={len(short_questions)}"
            )
        existing.content = dump_json(questions)
        existing.status = "completed"
        existing.error = ""
        db.commit()
        db.refresh(existing)
        return existing
    except Exception as exc:
        existing.status = "failed"
        existing.error = str(exc)
        db.commit()
        raise


def _parse_quiz_json(raw: str) -> list[dict]:
    text = raw.strip()
    if text.startswith("```"):
        text = text.strip("`")
        if text.lower().startswith("json"):
            text = text[4:].strip()
    start = text.find("[")
    end = text.rfind("]")
    if start != -1 and end != -1:
        text = text[start:end + 1]
    try:
        data = json.loads(text)
        return data if isinstance(data, list) else []
    except json.JSONDecodeError:
        return []


def answer_question(db: Session, course_id: int, question: str, use_web: bool = True) -> ChatMessage:
    course = db.get(Course, course_id)
    if not course:
        raise ValueError("Course not found")

    context = build_course_context(db, course)
    history = (
        db.query(ChatMessage)
        .filter(ChatMessage.course_id == course_id)
        .order_by(ChatMessage.id.desc())
        .limit(10)
        .all()
    )
    history_text = "\n".join(f"{msg.role}: {msg.content}" for msg in reversed(history))
    user_prompt = (
        "你是一位研究型学习导师。请基于课程资料回答问题，必要时联网补充。\n"
        "回答要求：普通话为主，保留术语并解释中文意思；先直接回答，再说明依据。\n"
        "如果资料不足，请明确说明哪些来自课程资料、哪些来自网络。\n\n"
        f"课程资料：\n{context}\n\n"
        f"最近对话：\n{history_text}\n\n"
        f"学生问题：{question}"
    )

    db.add(ChatMessage(course_id=course_id, role="user", content=question))
    db.commit()

    answer, sources = generate_text(db, user_prompt, system=SYSTEM_TEACHER, use_web=use_web, model_key="chat_model")
    assistant = ChatMessage(
        course_id=course_id,
        role="assistant",
        content=answer,
        sources_json=dump_json(sources),
    )
    db.add(assistant)
    db.commit()
    db.refresh(assistant)
    return assistant
