import json

from sqlalchemy import or_
from sqlalchemy.orm import Session

from ..models import Asset, Module, Transcript, dump_json, load_json
from .document_parser import extract_document
from .llm import SYSTEM_TEACHER, generate_text
from .storage import asset_path
from .text_utils import simplify_chinese


def _extract_reference_text(db: Session, lecture_id: int) -> list[str]:
    refs = (
        db.query(Asset)
        .filter(Asset.lecture_id == lecture_id, Asset.kind == "reference")
        .order_by(Asset.sort_order, Asset.id)
        .all()
    )
    if not refs:
        refs = (
            db.query(Asset)
            .filter(
                Asset.lecture_id == lecture_id,
                Asset.kind.in_(["document", "image"]),
                or_(
                    Asset.original_name.contains("逐字稿"),
                    Asset.original_name.contains("翻译"),
                ),
            )
            .order_by(Asset.sort_order, Asset.id)
            .all()
        )
    parts = []
    for asset in refs:
        if asset.extracted_text:
            parts.append(asset.extracted_text)
            continue
        path = asset_path(lecture_id, asset.stored_name)
        result = extract_document(str(path), "document")
        text = result.get("text", "")
        asset.extracted_text = text
        asset.extracted_json = dump_json(result.get("pages", []))
        db.commit()
        if text:
            parts.append(text)
    return parts


def calibrate_transcript(db: Session, lecture_id: int) -> Module:
    transcript = db.query(Transcript).filter(Transcript.lecture_id == lecture_id).first()
    if not transcript or not transcript.original_text:
        raise ValueError("Transcript not found or empty")

    existing_module = (
        db.query(Module)
        .filter(Module.lecture_id == lecture_id, Module.module_type == "calibration")
        .first()
    )
    if existing_module and existing_module.status == "completed":
        return existing_module

    refs = _extract_reference_text(db, lecture_id)
    if not refs:
        raise ValueError("No reference interpretation documents found. Please upload them as 同传文档.")

    reference_text = "\n\n".join(refs)[:30000]
    prompt = (
        "你是课程逐字稿校对专家。请对比下面两部分：\n"
        "第一部分是系统自动生成的逐字稿和中文翻译；\n"
        "第二部分是课堂同声传译参考文档。\n\n"
        "请判断、分析差异，并输出一份中文校准分析报告。\n"
        "报告应包含：主要差异、错误原因、缺失或误识别内容、以及具体修正建议。不要输出 JSON，也不要输出代码块。\n\n"
        f"系统逐字稿：\n{transcript.original_text[:15000]}\n\n"
        f"系统中文翻译：\n{(transcript.translated_text or '（暂无）')[:15000]}\n\n"
        f"同声传译参考文档：\n{reference_text}"
    )

    try:
        raw, _ = generate_text(db, prompt, system=SYSTEM_TEACHER, max_tokens=4000)
    except Exception as exc:
        raise RuntimeError(f"Calibration LLM request failed: {exc}")

    analysis = simplify_chinese(raw.strip())
    calibrated_original = transcript.original_text
    calibrated_translated = transcript.translated_text

    transcript.original_text = calibrated_original
    transcript.translated_text = calibrated_translated
    db.commit()

    module = (
        db.query(Module)
        .filter(Module.lecture_id == lecture_id, Module.module_type == "calibration")
        .first()
    )
    if module and module.status == "completed":
        return module
    if not module:
        module = Module(
            lecture_id=lecture_id,
            module_type="calibration",
            title="同传校准",
            status="completed",
        )
        db.add(module)
    module.content = analysis
    module.status = "completed"
    module.error = ""
    db.commit()
    db.refresh(module)
    return module