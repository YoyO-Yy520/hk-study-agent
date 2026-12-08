from datetime import datetime
from typing import Any

from pydantic import BaseModel, Field


class CourseCreate(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    code: str = ""
    description: str = ""


class CourseUpdate(BaseModel):
    name: str | None = None
    code: str | None = None
    description: str | None = None


class CourseOut(BaseModel):
    id: int
    name: str
    code: str
    description: str
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}


class LectureCreate(BaseModel):
    title: str = Field(min_length=1, max_length=255)
    week_number: int = 1
    lecture_date: str = ""


class LectureUpdate(BaseModel):
    title: str | None = None
    week_number: int | None = None
    lecture_date: str | None = None


class LectureOut(BaseModel):
    id: int
    course_id: int
    title: str
    week_number: int
    lecture_date: str
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}


class AssetOut(BaseModel):
    id: int
    lecture_id: int
    original_name: str
    mime_type: str
    kind: str
    size_bytes: int
    sort_order: int
    status: str
    created_at: datetime

    model_config = {"from_attributes": True}


class TranscriptOut(BaseModel):
    id: int
    lecture_id: int
    original_text: str
    translated_text: str
    segments: list[dict[str, Any]] = []
    speaker_map: dict[str, str] = {}
    status: str
    progress: float
    error: str
    updated_at: datetime


class TranscriptUpdate(BaseModel):
    speaker_map: dict[str, str] | None = None


class ModuleGenerate(BaseModel):
    force: bool = False


class ModuleOut(BaseModel):
    id: int
    lecture_id: int
    module_type: str
    title: str
    content: str
    sources: list[dict[str, Any]] = []
    status: str
    error: str
    updated_at: datetime


class ModuleHighlightCreate(BaseModel):
    quote: str = Field(min_length=1, max_length=500)
    color: str = "yellow"
    start_offset: int = 0
    end_offset: int = 0


class ModuleHighlightOut(BaseModel):
    id: int
    module_id: int
    quote: str
    color: str
    start_offset: int
    end_offset: int
    created_at: datetime

    model_config = {"from_attributes": True}


class AnnotationCreate(BaseModel):
    target_type: str = "transcript"
    quote: str = ""
    note: str = ""
    color: str = "yellow"
    start_offset: int = 0
    end_offset: int = 0


class AnnotationUpdate(BaseModel):
    quote: str | None = None
    note: str | None = None
    color: str | None = None
    start_offset: int | None = None
    end_offset: int | None = None


class AnnotationOut(BaseModel):
    id: int
    lecture_id: int
    target_type: str
    quote: str
    note: str
    color: str
    start_offset: int
    end_offset: int
    created_at: datetime

    model_config = {"from_attributes": True}


class ChatMessageIn(BaseModel):
    content: str


class ChatMessageOut(BaseModel):
    id: int
    course_id: int
    role: str
    content: str
    sources: list[dict[str, Any]] = []
    created_at: datetime


class SettingsOut(BaseModel):
    openai_api_key: str = ""
    openai_base_url: str = ""
    openai_model: str = ""
    chat_model: str = ""
    whisper_model: str = ""
    whisper_language: str = "auto"
    enable_web_search: bool = True
    hf_token: str = ""


class SettingsUpdate(BaseModel):
    openai_api_key: str | None = None
    openai_base_url: str | None = None
    openai_model: str | None = None
    chat_model: str | None = None
    whisper_model: str | None = None
    whisper_language: str | None = None
    enable_web_search: bool | None = None
    hf_token: str | None = None

class VocabularyWordCreate(BaseModel):
    term: str
    term_type: str = "word"
    part_of_speech: str = ""
    phonetic_us: str = ""
    phonetic_uk: str = ""
    meaning_zh: str = ""
    meaning_en: str = ""
    example_sentence: str = ""
    source_type: str = "manual"
    importance: int = 1


class VocabularyWordUpdate(BaseModel):
    term: str | None = None
    term_type: str | None = None
    part_of_speech: str | None = None
    phonetic_us: str | None = None
    phonetic_uk: str | None = None
    meaning_zh: str | None = None
    meaning_en: str | None = None
    example_sentence: str | None = None
    importance: int | None = None
    status: str | None = None
    mastery_level: int | None = None
    favorite: bool | None = None
    ignored: bool | None = None


class VocabularyWordOut(BaseModel):
    id: int
    term: str
    normalized_term: str
    term_type: str
    part_of_speech: str
    phonetic_us: str
    phonetic_uk: str
    meaning_zh: str
    meaning_en: str
    example_sentence: str
    importance: int
    frequency: int
    source_type: str
    status: str
    mastery_level: int
    consecutive_correct: int
    favorite: bool
    ignored: bool
    next_review_at: datetime | None = None
    last_reviewed_at: datetime | None = None
    occurrences: list[dict[str, Any]] = []
    created_at: datetime
    updated_at: datetime


class VocabularyReviewCreate(BaseModel):
    correct: bool
    question_type: str = ""
    self_rating: str = ""
    response_ms: int = 0


class VocabularyReviewOut(BaseModel):
    id: int
    word_id: int
    question_type: str
    correct: bool
    self_rating: str
    response_ms: int
    reviewed_at: datetime

    model_config = {"from_attributes": True}
