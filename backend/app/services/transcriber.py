import os
import threading
from dataclasses import dataclass
from pathlib import Path

from ..config import MODEL_CACHE_DIR

os.environ.setdefault("HF_HOME", str(MODEL_CACHE_DIR))
from ..database import SessionLocal
from ..models import Asset, Transcript, dump_json
from .llm import GenerationCancelled, translate_paragraphs
from .settings import get_setting
from .text_utils import simplify_chinese
from .storage import asset_path


@dataclass
class _Job:
    thread: threading.Thread
    cancel_event: threading.Event


class TranscriptionCancelled(Exception):
    pass


_jobs: dict[int, _Job] = {}
_jobs_lock = threading.Lock()
_ACTIVE_STATUSES = {"queued", "running", "loading_model", "transcribing", "translating"}


def format_ts(seconds: float) -> str:
    seconds = max(0, int(seconds))
    h = seconds // 3600
    m = (seconds % 3600) // 60
    s = seconds % 60
    return f"{h:02d}:{m:02d}:{s:02d}"


def _check_cancelled(cancel_event: threading.Event) -> None:
    if cancel_event.is_set():
        raise TranscriptionCancelled()


def _update(
    lecture_id: int,
    progress: float,
    status: str,
    error: str = "",
    cancel_event: threading.Event | None = None,
) -> bool:
    if cancel_event and cancel_event.is_set():
        return False
    with SessionLocal() as db:
        transcript = db.query(Transcript).filter(Transcript.lecture_id == lecture_id).first()
        if not transcript:
            return False
        if transcript.status == "cancelled":
            return False
        transcript.progress = progress
        transcript.status = status
        transcript.error = error
        db.commit()
        return True


def _mark_cancelled(lecture_id: int) -> None:
    with SessionLocal() as db:
        transcript = db.query(Transcript).filter(Transcript.lecture_id == lecture_id).first()
        if not transcript:
            return
        transcript.status = "cancelled"
        transcript.error = ""
        db.commit()


def _diarize(path: str, hf_token: str):
    if not hf_token:
        return None
    try:
        from pyannote.audio import Pipeline

        pipeline = Pipeline.from_pretrained(
            "pyannote/speaker-diarization-3.1",
            use_auth_token=hf_token,
        )
        diarization = pipeline(str(path))
        turns = []
        for turn, _, speaker in diarization.itertracks(yield_label=True):
            turns.append((turn.start, turn.end, str(speaker)))
        return turns
    except Exception:
        return None


def _transcribe_one(
    model,
    path: Path,
    language: str | None,
    hf_token: str,
    base_seconds: float,
    cancel_event: threading.Event,
) -> tuple[list[dict], float]:
    _check_cancelled(cancel_event)
    segments, info = model.transcribe(
        str(path),
        language=language,
        vad_filter=True,
        beam_size=1,
    )
    try:
        _check_cancelled(cancel_event)
        turns = _diarize(str(path), hf_token) if hf_token else None
        _check_cancelled(cancel_event)
        duration = float(getattr(info, "duration", 0.0))
        out = []
        for segment in segments:
            _check_cancelled(cancel_event)
            start = base_seconds + float(segment.start)
            end = base_seconds + float(segment.end)
            speaker = "说话人1"
            if turns:
                relative_mid = float(segment.start) + (float(segment.end) - float(segment.start)) / 2
                for turn_start, turn_end, label in turns:
                    if turn_start <= relative_mid <= turn_end:
                        speaker = label
                        break
            out.append(
                {
                    "start": start,
                    "end": end,
                    "speaker": speaker,
                    "text": segment.text.strip(),
                }
            )
        return out, duration
    finally:
        close = getattr(segments, "close", None)
        if callable(close):
            close()


def _group_paragraphs(segments: list[dict], max_gap: float = 2.8, max_chars: int = 600) -> list[dict]:
    paragraphs = []
    current = None
    for segment in segments:
        text = simplify_chinese(segment["text"].strip())
        if not text:
            continue
        if (
            current is None
            or segment["speaker"] != current["speaker"]
            or segment["start"] - current["end"] > max_gap
            or len(current["text"]) + len(text) > max_chars
        ):
            if current is not None:
                paragraphs.append(current)
            current = {
                "start": segment["start"],
                "end": segment["end"],
                "speaker": segment["speaker"],
                "text": text,
            }
        else:
            current["end"] = segment["end"]
            current["text"] += " " + text
    if current is not None:
        paragraphs.append(current)
    return paragraphs

def _run(lecture_id: int, audio_assets: list[Asset], cancel_event: threading.Event) -> None:
    try:
        _check_cancelled(cancel_event)
        with SessionLocal() as db:
            model_size = get_setting(db, "whisper_model") or "small"
            language_setting = get_setting(db, "whisper_language") or "auto"
            hf_token = get_setting(db, "hf_token") or ""
        language = None if language_setting == "auto" else language_setting

        from faster_whisper import WhisperModel

        _update(lecture_id, 0.02, "loading_model", cancel_event=cancel_event)
        _check_cancelled(cancel_event)
        model = WhisperModel(model_size, device="auto", compute_type="int8", download_root=str(MODEL_CACHE_DIR))
        _check_cancelled(cancel_event)

        all_segments = []
        base_seconds = 0.0
        total = max(len(audio_assets), 1)
        for index, asset in enumerate(audio_assets):
            _check_cancelled(cancel_event)
            if not _update(lecture_id, 0.05 + 0.75 * (index / total), "transcribing", cancel_event=cancel_event):
                raise TranscriptionCancelled()
            path = asset_path(lecture_id, asset.stored_name)
            segments, duration = _transcribe_one(model, path, language, hf_token, base_seconds, cancel_event)
            all_segments.extend(segments)
            base_seconds += duration

        _check_cancelled(cancel_event)
        paragraphs = _group_paragraphs(all_segments)
        speaker_map = {}
        for segment in paragraphs:
            speaker = segment["speaker"]
            speaker_map.setdefault(speaker, speaker)

        original_text = "\n\n".join(
            f"[{segment['speaker']}] {format_ts(segment['start'])} - {format_ts(segment['end'])}\n{segment['text']}"
            for segment in paragraphs
        )

        if not _update(lecture_id, 0.86, "translating", cancel_event=cancel_event):
            raise TranscriptionCancelled()
        translated = ""
        try:
            with SessionLocal() as db:
                translated = translate_paragraphs(
                    db,
                    paragraphs,
                    should_cancel=cancel_event.is_set,
                )
        except GenerationCancelled as exc:
            raise TranscriptionCancelled() from exc
        except Exception:
            translated = ""
        _check_cancelled(cancel_event)
        with SessionLocal() as db:
            transcript = db.query(Transcript).filter(Transcript.lecture_id == lecture_id).first()
            if not transcript or transcript.status == "cancelled":
                raise TranscriptionCancelled()
            transcript.original_text = original_text
            transcript.translated_text = translated
            transcript.segments_json = dump_json(paragraphs)
            transcript.speaker_map_json = dump_json(speaker_map)
            transcript.status = "completed"
            transcript.progress = 1.0
            transcript.error = ""
            db.commit()

        try:
            from .vocabulary import extract_vocabulary

            with SessionLocal() as vocab_db:
                extract_vocabulary(vocab_db, lecture_id)
        except Exception:
            pass
    except TranscriptionCancelled:
        _mark_cancelled(lecture_id)
    except Exception as exc:
        if cancel_event.is_set():
            _mark_cancelled(lecture_id)
        else:
            _update(lecture_id, 0, "failed", str(exc))
    finally:
        with _jobs_lock:
            job = _jobs.get(lecture_id)
            if job and job.thread is threading.current_thread():
                _jobs.pop(lecture_id, None)


def start_transcription(lecture_id: int, audio_assets: list[Asset]) -> Transcript:
    with _jobs_lock:
        existing = _jobs.get(lecture_id)
        if existing and existing.thread.is_alive():
            raise RuntimeError("Transcription is already running for this lecture.")

        with SessionLocal() as db:
            transcript = db.query(Transcript).filter(Transcript.lecture_id == lecture_id).first()
            if not transcript:
                transcript = Transcript(lecture_id=lecture_id, status="queued", progress=0)
                db.add(transcript)
            else:
                transcript.status = "queued"
                transcript.progress = 0
                transcript.error = ""
            db.commit()
            db.refresh(transcript)

        cancel_event = threading.Event()
        thread = threading.Thread(
            target=_run,
            args=(lecture_id, audio_assets, cancel_event),
            daemon=True,
        )
        _jobs[lecture_id] = _Job(thread=thread, cancel_event=cancel_event)
        thread.start()
        return transcript


def cancel_transcription(lecture_id: int) -> Transcript:
    active_job = False
    with _jobs_lock:
        job = _jobs.get(lecture_id)
        if job and job.thread.is_alive():
            active_job = True
            job.cancel_event.set()

    with SessionLocal() as db:
        transcript = db.query(Transcript).filter(Transcript.lecture_id == lecture_id).first()
        if not transcript:
            raise RuntimeError("No transcript found for this lecture.")
        if not active_job and transcript.status not in _ACTIVE_STATUSES:
            raise RuntimeError("No active transcription for this lecture.")
        transcript.status = "cancelled"
        transcript.error = ""
        db.commit()
        db.refresh(transcript)
        return transcript
