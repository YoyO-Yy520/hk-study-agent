from pathlib import Path
from typing import Any

from fastapi import BackgroundTasks, Depends, FastAPI, File, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import func
from sqlalchemy.orm import Session

from . import models, schemas
from .config import DATA_DIR, UPLOAD_DIR
from .database import Base, engine, get_db
from .models import (
    Annotation,
    Asset,
    ChatMessage,
    Course,
    Lecture,
    Module,
    ModuleHighlight,
    Transcript,
    dump_json,
    load_json,
)
from .services.calibration import calibrate_transcript
from .services.document_parser import extract_document
from .services.export import export_lecture, export_module
from .services.settings import get_setting, get_settings_dict, set_setting
from .services.storage import asset_path, classify_file, save_upload
from .services.llm import translate_paragraphs, translate_transcript
from .services.study import MODULE_TYPES, answer_question, build_lecture_context, generate_module
from .routes import vocabulary as vocabulary_routes
from .services.transcriber import (
    _group_paragraphs,
    cancel_transcription,
    format_ts,
    start_transcription,
)

Base.metadata.create_all(bind=engine)

app = FastAPI(title="港硕教秘", version="0.1.0")
app.include_router(vocabulary_routes.router)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def course_out(course: Course) -> schemas.CourseOut:
    return schemas.CourseOut.model_validate(course)


def lecture_out(lecture: Lecture) -> schemas.LectureOut:
    return schemas.LectureOut.model_validate(lecture)


def asset_out(asset: Asset) -> schemas.AssetOut:
    return schemas.AssetOut.model_validate(asset)


def transcript_out(transcript: Transcript) -> schemas.TranscriptOut:
    return schemas.TranscriptOut(
        id=transcript.id,
        lecture_id=transcript.lecture_id,
        original_text=transcript.original_text,
        translated_text=transcript.translated_text,
        segments=load_json(transcript.segments_json, []),
        speaker_map=load_json(transcript.speaker_map_json, {}),
        status=transcript.status,
        progress=transcript.progress,
        error=transcript.error,
        updated_at=transcript.updated_at,
    )


def module_out(module: Module) -> schemas.ModuleOut:
    return schemas.ModuleOut(
        id=module.id,
        lecture_id=module.lecture_id,
        module_type=module.module_type,
        title=module.title,
        content=module.content,
        sources=load_json(module.sources_json, []),
        status=module.status,
        error=module.error,
        updated_at=module.updated_at,
    )


def annotation_out(annotation: Annotation) -> schemas.AnnotationOut:
    return schemas.AnnotationOut.model_validate(annotation)


def chat_out(message: ChatMessage) -> schemas.ChatMessageOut:
    return schemas.ChatMessageOut(
        id=message.id,
        course_id=message.course_id,
        role=message.role,
        content=message.content,
        sources=load_json(message.sources_json, []),
        created_at=message.created_at,
    )


@app.get("/api/health")
def health():
    return {"status": "ok"}


@app.get("/api/courses")
def list_courses(db: Session = Depends(get_db)):
    courses = db.query(Course).order_by(Course.updated_at.desc()).all()
    return [course_out(course) for course in courses]


@app.post("/api/courses", response_model=schemas.CourseOut)
def create_course(payload: schemas.CourseCreate, db: Session = Depends(get_db)):
    course = Course(name=payload.name, code=payload.code, description=payload.description)
    db.add(course)
    db.commit()
    db.refresh(course)
    return course_out(course)


@app.get("/api/courses/{course_id}", response_model=schemas.CourseOut)
def get_course(course_id: int, db: Session = Depends(get_db)):
    course = db.get(Course, course_id)
    if not course:
        raise HTTPException(status_code=404, detail="Course not found")
    return course_out(course)


@app.patch("/api/courses/{course_id}", response_model=schemas.CourseOut)
def update_course(course_id: int, payload: schemas.CourseUpdate, db: Session = Depends(get_db)):
    course = db.get(Course, course_id)
    if not course:
        raise HTTPException(status_code=404, detail="Course not found")
    for key, value in payload.model_dump(exclude_unset=True).items():
        setattr(course, key, value)
    db.commit()
    db.refresh(course)
    return course_out(course)


@app.delete("/api/courses/{course_id}")
def delete_course(course_id: int, db: Session = Depends(get_db)):
    course = db.get(Course, course_id)
    if not course:
        raise HTTPException(status_code=404, detail="Course not found")
    db.delete(course)
    db.commit()
    return {"ok": True}


@app.get("/api/courses/{course_id}/lectures")
def list_lectures(course_id: int, db: Session = Depends(get_db)):
    if not db.get(Course, course_id):
        raise HTTPException(status_code=404, detail="Course not found")
    lectures = (
        db.query(Lecture)
        .filter(Lecture.course_id == course_id)
        .order_by(Lecture.week_number, Lecture.id)
        .all()
    )
    return [lecture_out(lecture) for lecture in lectures]


@app.post("/api/courses/{course_id}/lectures", response_model=schemas.LectureOut)
def create_lecture(course_id: int, payload: schemas.LectureCreate, db: Session = Depends(get_db)):
    if not db.get(Course, course_id):
        raise HTTPException(status_code=404, detail="Course not found")
    lecture = Lecture(
        course_id=course_id,
        title=payload.title,
        week_number=payload.week_number,
        lecture_date=payload.lecture_date,
    )
    db.add(lecture)
    db.commit()
    db.refresh(lecture)
    return lecture_out(lecture)


@app.get("/api/lectures/{lecture_id}", response_model=schemas.LectureOut)
def get_lecture(lecture_id: int, db: Session = Depends(get_db)):
    lecture = db.get(Lecture, lecture_id)
    if not lecture:
        raise HTTPException(status_code=404, detail="Lecture not found")
    return lecture_out(lecture)


@app.patch("/api/lectures/{lecture_id}", response_model=schemas.LectureOut)
def update_lecture(lecture_id: int, payload: schemas.LectureUpdate, db: Session = Depends(get_db)):
    lecture = db.get(Lecture, lecture_id)
    if not lecture:
        raise HTTPException(status_code=404, detail="Lecture not found")
    for key, value in payload.model_dump(exclude_unset=True).items():
        setattr(lecture, key, value)
    db.commit()
    db.refresh(lecture)
    return lecture_out(lecture)


@app.delete("/api/lectures/{lecture_id}")
def delete_lecture(lecture_id: int, db: Session = Depends(get_db)):
    lecture = db.get(Lecture, lecture_id)
    if not lecture:
        raise HTTPException(status_code=404, detail="Lecture not found")
    db.delete(lecture)
    db.commit()
    return {"ok": True}


@app.post("/api/lectures/{lecture_id}/assets")
async def upload_assets(
    lecture_id: int,
    background_tasks: BackgroundTasks,
    files: list[UploadFile] = File(...),
    role: str = Query("normal"),
    db: Session = Depends(get_db),
):
    if not db.get(Lecture, lecture_id):
        raise HTTPException(status_code=404, detail="Lecture not found")
    max_order = db.query(func.max(Asset.sort_order)).filter(Asset.lecture_id == lecture_id).scalar() or 0
    created = []
    for index, upload in enumerate(files):
        stored_name, kind, size = save_upload(upload, lecture_id)
        asset_kind = "reference" if role == "reference" else kind
        asset = Asset(
            lecture_id=lecture_id,
            original_name=upload.filename or "upload",
            stored_name=stored_name,
            mime_type=upload.content_type or "",
            kind=asset_kind,
            size_bytes=size,
            sort_order=max_order + index + 1,
            status="ready",
        )
        db.add(asset)
        db.commit()
        db.refresh(asset)
        created.append(asset)
        if kind in {"document", "image"}:
            background_tasks.add_task(extract_asset_background, asset.id)
    return [asset_out(asset) for asset in created]


def extract_asset_background(asset_id: int) -> None:
    with SessionLocal() as db:
        asset = db.get(Asset, asset_id)
        if not asset:
            return
        path = asset_path(asset.lecture_id, asset.stored_name)
        result = extract_document(str(path), asset.kind)
        asset.extracted_text = result.get("text", "")
        asset.extracted_json = dump_json(result.get("pages", []))
        db.commit()


@app.get("/api/lectures/{lecture_id}/assets")
def list_assets(lecture_id: int, db: Session = Depends(get_db)):
    if not db.get(Lecture, lecture_id):
        raise HTTPException(status_code=404, detail="Lecture not found")
    assets = (
        db.query(Asset)
        .filter(Asset.lecture_id == lecture_id)
        .order_by(Asset.sort_order, Asset.id)
        .all()
    )
    return [asset_out(asset) for asset in assets]


@app.patch("/api/assets/{asset_id}", response_model=schemas.AssetOut)
def update_asset(asset_id: int, payload: dict[str, Any], db: Session = Depends(get_db)):
    asset = db.get(Asset, asset_id)
    if not asset:
        raise HTTPException(status_code=404, detail="Asset not found")
    if "sort_order" in payload:
        asset.sort_order = int(payload["sort_order"])
    if "status" in payload:
        asset.status = str(payload["status"])
    db.commit()
    db.refresh(asset)
    return asset_out(asset)


@app.delete("/api/assets/{asset_id}")
def delete_asset(asset_id: int, db: Session = Depends(get_db)):
    asset = db.get(Asset, asset_id)
    if not asset:
        raise HTTPException(status_code=404, detail="Asset not found")
    path = asset_path(asset.lecture_id, asset.stored_name)
    db.delete(asset)
    db.commit()
    path.unlink(missing_ok=True)
    return {"ok": True}


@app.get("/api/assets/{asset_id}/file")
def get_asset_file(asset_id: int, db: Session = Depends(get_db)):
    asset = db.get(Asset, asset_id)
    if not asset:
        raise HTTPException(status_code=404, detail="Asset not found")
    return FileResponse(asset_path(asset.lecture_id, asset.stored_name), filename=asset.original_name)


@app.get("/api/assets/{asset_id}/content")
def get_asset_content(asset_id: int, db: Session = Depends(get_db)):
    asset = db.get(Asset, asset_id)
    if not asset:
        raise HTTPException(status_code=404, detail="Asset not found")
    if not asset.extracted_text:
        path = asset_path(asset.lecture_id, asset.stored_name)
        result = extract_document(str(path), asset.kind)
        asset.extracted_text = result.get("text", "")
        asset.extracted_json = dump_json(result.get("pages", []))
        db.commit()
    return {
        "text": asset.extracted_text,
        "pages": load_json(asset.extracted_json, []),
    }


@app.get("/api/lectures/{lecture_id}/transcript")
def get_transcript(lecture_id: int, db: Session = Depends(get_db)):
    if not db.get(Lecture, lecture_id):
        raise HTTPException(status_code=404, detail="Lecture not found")
    transcript = db.query(Transcript).filter(Transcript.lecture_id == lecture_id).first()
    if not transcript:
        return {"exists": False}
    return {"exists": True, **transcript_out(transcript).model_dump()}


@app.post("/api/lectures/{lecture_id}/transcribe")
def transcribe_lecture(lecture_id: int, db: Session = Depends(get_db)):
    if not db.get(Lecture, lecture_id):
        raise HTTPException(status_code=404, detail="Lecture not found")
    audio_assets = (
        db.query(Asset)
        .filter(Asset.lecture_id == lecture_id, Asset.kind == "audio")
        .order_by(Asset.sort_order, Asset.id)
        .all()
    )
    if not audio_assets:
        raise HTTPException(status_code=400, detail="No audio assets found")
    transcript = start_transcription(lecture_id, audio_assets)
    return transcript_out(transcript)


@app.post("/api/lectures/{lecture_id}/transcribe/cancel")
def cancel_lecture_transcription(lecture_id: int, db: Session = Depends(get_db)):
    if not db.get(Lecture, lecture_id):
        raise HTTPException(status_code=404, detail="Lecture not found")
    try:
        transcript = cancel_transcription(lecture_id)
    except RuntimeError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    return transcript_out(transcript)


@app.patch("/api/lectures/{lecture_id}/transcript")
def update_transcript(lecture_id: int, payload: schemas.TranscriptUpdate, db: Session = Depends(get_db)):
    transcript = db.query(Transcript).filter(Transcript.lecture_id == lecture_id).first()
    if not transcript:
        raise HTTPException(status_code=404, detail="Transcript not found")
    if payload.speaker_map is not None:
        transcript.speaker_map_json = dump_json(payload.speaker_map)
    db.commit()
    db.refresh(transcript)
    return transcript_out(transcript)


@app.post("/api/lectures/{lecture_id}/translate")
def translate_lecture(lecture_id: int, db: Session = Depends(get_db)):
    transcript = db.query(Transcript).filter(Transcript.lecture_id == lecture_id).first()
    if not transcript:
        raise HTTPException(status_code=404, detail="Transcript not found")
    if not transcript.original_text:
        raise HTTPException(status_code=400, detail="No transcript text to translate")
    try:
        paragraphs = load_json(transcript.segments_json, [])
        if paragraphs:
            transcript.translated_text = translate_paragraphs(db, paragraphs)
        else:
            transcript.translated_text = translate_transcript(db, transcript.original_text)
        db.commit()
        db.refresh(transcript)
        return transcript_out(transcript)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))

@app.post("/api/lectures/{lecture_id}/regroup")
def regroup_transcript(lecture_id: int, db: Session = Depends(get_db)):
    transcript = db.query(Transcript).filter(Transcript.lecture_id == lecture_id).first()
    if not transcript:
        raise HTTPException(status_code=404, detail="Transcript not found")
    raw_segments = load_json(transcript.segments_json, [])
    paragraphs = _group_paragraphs(raw_segments)
    speaker_map = load_json(transcript.speaker_map_json, {})
    for segment in paragraphs:
        speaker_map.setdefault(segment["speaker"], segment["speaker"])
    original_text = "\n\n".join(
        f"[{segment['speaker']}] {format_ts(segment['start'])} - {format_ts(segment['end'])}\n{segment['text']}"
        for segment in paragraphs
    )
    transcript.segments_json = dump_json(paragraphs)
    transcript.speaker_map_json = dump_json(speaker_map)
    transcript.original_text = original_text
    db.commit()
    db.refresh(transcript)
    return transcript_out(transcript)

@app.post("/api/lectures/{lecture_id}/calibrate")
def calibrate_lecture(lecture_id: int, db: Session = Depends(get_db)):
    try:
        module = calibrate_transcript(db, lecture_id)
        return module_out(module)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))

@app.get("/api/lectures/{lecture_id}/modules")
def list_modules(lecture_id: int, db: Session = Depends(get_db)):
    modules = (
        db.query(Module)
        .filter(Module.lecture_id == lecture_id)
        .order_by(Module.id)
        .all()
    )
    return [module_out(module) for module in modules]


@app.post("/api/lectures/{lecture_id}/modules/{module_type}/generate")
def create_module(
    lecture_id: int,
    module_type: str,
    payload: schemas.ModuleGenerate,
    db: Session = Depends(get_db),
):
    if module_type not in MODULE_TYPES:
        raise HTTPException(status_code=404, detail="Unknown module type")
    try:
        module = generate_module(db, lecture_id, module_type, force=payload.force)
        return module_out(module)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@app.get("/api/courses/{course_id}/chat")
def list_chat(course_id: int, db: Session = Depends(get_db)):
    messages = (
        db.query(ChatMessage)
        .filter(ChatMessage.course_id == course_id)
        .order_by(ChatMessage.id)
        .all()
    )
    return [chat_out(message) for message in messages]


@app.post("/api/courses/{course_id}/chat")
def send_chat(course_id: int, payload: schemas.ChatMessageIn, db: Session = Depends(get_db)):
    try:
        message = answer_question(db, course_id, payload.content)
        return chat_out(message)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@app.get("/api/lectures/{lecture_id}/annotations")
def list_annotations(lecture_id: int, db: Session = Depends(get_db)):
    annotations = (
        db.query(Annotation)
        .filter(Annotation.lecture_id == lecture_id)
        .order_by(Annotation.start_offset, Annotation.id)
        .all()
    )
    return [annotation_out(annotation) for annotation in annotations]


@app.post("/api/lectures/{lecture_id}/annotations", response_model=schemas.AnnotationOut)
def create_annotation(lecture_id: int, payload: schemas.AnnotationCreate, db: Session = Depends(get_db)):
    if not db.get(Lecture, lecture_id):
        raise HTTPException(status_code=404, detail="Lecture not found")
    annotation = Annotation(lecture_id=lecture_id, **payload.model_dump())
    db.add(annotation)
    db.commit()
    db.refresh(annotation)
    return annotation_out(annotation)


@app.patch("/api/annotations/{annotation_id}", response_model=schemas.AnnotationOut)
def update_annotation(annotation_id: int, payload: schemas.AnnotationUpdate, db: Session = Depends(get_db)):
    annotation = db.get(Annotation, annotation_id)
    if not annotation:
        raise HTTPException(status_code=404, detail="Annotation not found")
    for key, value in payload.model_dump(exclude_unset=True).items():
        setattr(annotation, key, value)
    db.commit()
    db.refresh(annotation)
    return annotation_out(annotation)


@app.delete("/api/annotations/{annotation_id}")
def delete_annotation(annotation_id: int, db: Session = Depends(get_db)):
    annotation = db.get(Annotation, annotation_id)
    if not annotation:
        raise HTTPException(status_code=404, detail="Annotation not found")
    db.delete(annotation)
    db.commit()
    return {"ok": True}


@app.get("/api/lectures/{lecture_id}/export")
def export_lecture_file(
    lecture_id: int,
    format: str = Query("pdf"),
    db: Session = Depends(get_db),
):
    path = export_lecture(db, lecture_id, format)
    media_type = "application/pdf" if format == "pdf" else "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    return FileResponse(path, media_type=media_type, filename=path.name)


@app.get("/api/modules/{module_id}/export")
def export_module_file(
    module_id: int,
    format: str = Query("pdf"),
    db: Session = Depends(get_db),
):
    if format not in {"pdf", "docx"}:
        raise HTTPException(status_code=400, detail="Unsupported export format")
    try:
        path = export_module(db, module_id, format)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    media_type = "application/pdf" if format == "pdf" else "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    return FileResponse(path, media_type=media_type, filename=path.name)


@app.get("/api/modules/{module_id}/highlights", response_model=list[schemas.ModuleHighlightOut])
def list_module_highlights(module_id: int, db: Session = Depends(get_db)):
    if not db.get(Module, module_id):
        raise HTTPException(status_code=404, detail="Module not found")
    return (
        db.query(ModuleHighlight)
        .filter(ModuleHighlight.module_id == module_id)
        .order_by(ModuleHighlight.created_at, ModuleHighlight.id)
        .all()
    )


@app.post("/api/modules/{module_id}/highlights", response_model=schemas.ModuleHighlightOut)
def create_module_highlight(
    module_id: int,
    payload: schemas.ModuleHighlightCreate,
    db: Session = Depends(get_db),
):
    if not db.get(Module, module_id):
        raise HTTPException(status_code=404, detail="Module not found")
    quote = payload.quote.strip()
    if not quote:
        raise HTTPException(status_code=400, detail="Highlight text is empty")
    existing = (
        db.query(ModuleHighlight)
        .filter(
            ModuleHighlight.module_id == module_id,
            ModuleHighlight.quote == quote,
            ModuleHighlight.start_offset == payload.start_offset,
            ModuleHighlight.end_offset == payload.end_offset,
        )
        .first()
    )
    if existing:
        return existing
    highlight = ModuleHighlight(
        module_id=module_id,
        quote=quote,
        color=payload.color or "yellow",
        start_offset=payload.start_offset,
        end_offset=payload.end_offset,
    )
    db.add(highlight)
    db.commit()
    db.refresh(highlight)
    return highlight


@app.delete("/api/module-highlights/{highlight_id}")
def delete_module_highlight(highlight_id: int, db: Session = Depends(get_db)):
    highlight = db.get(ModuleHighlight, highlight_id)
    if not highlight:
        raise HTTPException(status_code=404, detail="Highlight not found")
    db.delete(highlight)
    db.commit()
    return {"ok": True}


@app.get("/api/settings", response_model=schemas.SettingsOut)
def read_settings(db: Session = Depends(get_db)):
    data = get_settings_dict(db)
    return schemas.SettingsOut(
        openai_api_key=data["openai_api_key"],
        openai_base_url=data["openai_base_url"],
        openai_model=data["openai_model"],
        chat_model=data["chat_model"],
        whisper_model=data["whisper_model"],
        whisper_language=data["whisper_language"],
        enable_web_search=data["enable_web_search"] == "true",
        hf_token=data["hf_token"],
    )


@app.put("/api/settings", response_model=schemas.SettingsOut)
def write_settings(payload: schemas.SettingsUpdate, db: Session = Depends(get_db)):
    values = payload.model_dump(exclude_unset=True)
    for key, value in values.items():
        if value is not None:
            set_setting(db, key, "true" if value is True else "false" if value is False else str(value))
    return read_settings(db)


@app.post("/api/settings/test")
def test_settings_connection(db: Session = Depends(get_db)):
    from .services.llm import generate_text

    try:
        text, _ = generate_text(db, "Reply with exactly: OK", system="You are a connection test.")
        return {"ok": True, "reply": text.strip(), "model": get_setting(db, "openai_model")}
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))

@app.get("/api/backup")
def backup(db: Session = Depends(get_db)):
    import shutil
    import tempfile
    from zipfile import ZipFile

    temp_dir = Path(tempfile.mkdtemp())
    zip_path = temp_dir / "hong_kong_study_agent_backup.zip"
    with ZipFile(zip_path, "w") as archive:
        for file in DATA_DIR.rglob("*"):
            if file.is_file():
                archive.write(file, file.relative_to(DATA_DIR))
    return FileResponse(zip_path, media_type="application/zip", filename="hong_kong_study_agent_backup.zip")


from .database import SessionLocal

FRONTEND_DIST = Path(__file__).resolve().parents[2] / "frontend" / "dist-app"
if FRONTEND_DIST.is_dir():
    app.mount("/", StaticFiles(directory=FRONTEND_DIST, html=True), name="frontend")
