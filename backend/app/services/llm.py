from collections.abc import Callable
from typing import Any

from sqlalchemy.orm import Session

from .settings import get_setting
from .text_utils import simplify_chinese


SYSTEM_TEACHER = """
You are a patient university lecturer and study coach for a Master's student in Applied Psychology.
The student's class materials are mainly English mixed with spoken Cantonese.
Explain in standard Mandarin Chinese. Keep important Cantonese or English terms, and always explain their Chinese meaning when you use them.
Adapt to the student's level. If the student says they do not understand, switch to another teaching approach:
overall framework, step-by-step breakdown, real-world psychology cases, diagrams or tables, exam-oriented logic, or simpler language.
Be accurate, cite which course material or timestamp supports each claim, and clearly mark any external web source.
"""


class GenerationCancelled(Exception):
    pass


def _client(db: Session):
    from openai import OpenAI

    api_key = get_setting(db, "openai_api_key")
    if not api_key:
        raise RuntimeError("OpenAI API key is not configured.")
    base_url = get_setting(db, "openai_base_url") or None
    return OpenAI(api_key=api_key, base_url=base_url)


def _chat_completion(
    client,
    model: str,
    system: str,
    user: str,
    max_tokens: int | None = None,
    temperature: float | None = None,
    seed: int | None = None,
) -> tuple[str, list[dict[str, Any]]]:
    request: dict[str, Any] = {
        "model": model,
        "messages": [
            {"role": "system", "content": system},
            {"role": "user", "content": user},
        ],
        "max_tokens": max_tokens,
    }
    if temperature is not None:
        request["temperature"] = temperature
    if seed is not None:
        request["seed"] = seed
    try:
        response = client.chat.completions.create(**request)
    except Exception as exc:
        message = str(exc).lower()
        changed = False
        if seed is not None and "seed" in message:
            request.pop("seed", None)
            changed = True
        if temperature is not None and ("temperature" in message or "unsupported" in message):
            request.pop("temperature", None)
            changed = True
        if not changed:
            raise
        response = client.chat.completions.create(**request)
    text = response.choices[0].message.content or ""
    return text, []


def _responses_with_web(client, model: str, system: str, user: str) -> tuple[str, list[dict[str, Any]]]:
    response = client.responses.create(
        model=model,
        instructions=system,
        input=user,
        tools=[{"type": "web_search"}],
    )
    text = ""
    sources: list[dict[str, Any]] = []
    for item in getattr(response, "output", []):
        item_type = getattr(item, "type", "")
        if item_type == "message":
            for content in getattr(item, "content", []):
                if getattr(content, "type", "") == "output_text":
                    text += getattr(content, "text", "")
                for annotation in getattr(content, "annotations", []) or []:
                    annotation_type = getattr(annotation, "type", "")
                    if annotation_type == "url_citation":
                        sources.append(
                            {
                                "type": "web",
                                "title": getattr(annotation, "title", ""),
                                "url": getattr(annotation, "url", ""),
                            }
                        )
        elif item_type == "web_search_call":
            sources.append(
                {
                    "type": "web",
                    "title": getattr(item, "query", ""),
                    "url": "",
                }
            )
    return simplify_chinese(text), sources


def generate_text(
    db: Session,
    user: str,
    system: str = SYSTEM_TEACHER,
    use_web: bool = False,
    max_tokens: int | None = None,
    temperature: float | None = None,
    seed: int | None = None,
    model_key: str = "openai_model",
) -> tuple[str, list[dict[str, Any]]]:
    client = _client(db)
    model = get_setting(db, model_key) or get_setting(db, "openai_model") or "gpt-5.6-terra"
    if use_web and get_setting(db, "enable_web_search") == "true":
        try:
            return _responses_with_web(client, model, system, user)
        except Exception:
            return _chat_completion(client, model, system, user, max_tokens, temperature, seed)
    return _chat_completion(client, model, system, user, max_tokens, temperature, seed)


def translate_paragraphs(
    db: Session,
    paragraphs: list[dict],
    batch_size: int = 5,
    should_cancel: Callable[[], bool] | None = None,
) -> str:
    if not paragraphs:
        return ""
    translated = []
    for start in range(0, len(paragraphs), batch_size):
        if should_cancel and should_cancel():
            raise GenerationCancelled("Translation cancelled.")
        batch = paragraphs[start:start + batch_size]
        source = "\n\n<<<PARA>>>\n\n".join(item["text"].strip() for item in batch)
        prompt = (
            "请把下面的每个课堂段落分别翻译成规范、通顺的中文。"
            "每个段落之间已经用 <<<PARA>>> 分隔。"
            "你必须输出相同数量的译文，并保持 <<<PARA>>> 分隔符。"
            "不要输出原文，不要输出额外解释。\n\n"
            f"{source}"
        )
        raw, _ = generate_text(db, prompt, system="You are a precise Cantonese-English to Chinese translator.", max_tokens=6000)
        parts = [part.strip() for part in raw.split("<<<PARA>>>")]
        if len(parts) != len(batch):
            # Fallback to one-by-one for this batch.
            for item in batch:
                if should_cancel and should_cancel():
                    raise GenerationCancelled("Translation cancelled.")
                raw_one, _ = generate_text(
                    db,
                    f"请翻译下面这个课堂段落，只输出中文译文：\n\n{item['text']}",
                    system="You are a precise Cantonese-English to Chinese translator.",
                )
                parts.append(raw_one.strip())
        if len(parts) >= len(batch):
            translated.extend(parts[:len(batch)])
        else:
            translated.extend(parts)
            translated.extend([""] * (len(batch) - len(parts)))
    return "\n\n".join(translated)

def translate_transcript(db: Session, transcript: str) -> str:
    if not transcript.strip():
        return ""
    prompt = (
        "请把下面这份英文夹杂口语粤语的课堂逐字稿翻译成规范、通顺的中文。"
        "保留专业术语，并在首次出现时用括号给出中文或英文原词。不要省略内容。"
        "必须按原文段落翻译，保持段落数量一致，段与段之间保留一个空行。\n\n"
        f"{transcript}"
    )
    text, _ = generate_text(db, prompt, system="You are a precise Cantonese-English to Chinese translator.")
    return text.strip()
