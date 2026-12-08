import sys
import tempfile
import time
import types
import unittest
from pathlib import Path
from types import SimpleNamespace

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.database import Base
from app.models import Course, Lecture, Transcript
from app.services import transcriber


class SlowSegments:
    def __init__(self):
        self.closed = False

    def __iter__(self):
        for index in range(100):
            if self.closed:
                return
            time.sleep(0.01)
            yield SimpleNamespace(start=index, end=index + 0.5, text=f"segment {index}")

    def close(self):
        self.closed = True


class FakeWhisperModel:
    def __init__(self, *args, **kwargs):
        time.sleep(0.02)

    def transcribe(self, *args, **kwargs):
        return SlowSegments(), SimpleNamespace(duration=100.0)


class TranscriberCancelTest(unittest.TestCase):
    def setUp(self):
        temp_root = Path(__file__).resolve().parent / ".tmp"
        temp_root.mkdir(exist_ok=True)
        self.temp_dir = tempfile.TemporaryDirectory(dir=temp_root)
        database_path = Path(self.temp_dir.name) / "test.db"
        self.engine = create_engine(f"sqlite:///{database_path}", connect_args={"check_same_thread": False})
        self.session_factory = sessionmaker(bind=self.engine, autoflush=False, autocommit=False)
        Base.metadata.create_all(bind=self.engine)

        self.original_session_factory = transcriber.SessionLocal
        transcriber.SessionLocal = self.session_factory

        with self.session_factory() as db:
            course = Course(name="Test course")
            db.add(course)
            db.flush()
            lecture = Lecture(course_id=course.id, title="Test lecture")
            db.add(lecture)
            db.commit()
            self.lecture_id = lecture.id

        fake_module = types.ModuleType("faster_whisper")
        fake_module.WhisperModel = FakeWhisperModel
        self.original_faster_whisper = sys.modules.get("faster_whisper")
        sys.modules["faster_whisper"] = fake_module

    def tearDown(self):
        transcriber.SessionLocal = self.original_session_factory
        if self.original_faster_whisper is None:
            sys.modules.pop("faster_whisper", None)
        else:
            sys.modules["faster_whisper"] = self.original_faster_whisper
        transcriber._jobs.pop(self.lecture_id, None)
        self.engine.dispose()
        self.temp_dir.cleanup()

    def wait_until(self, condition, timeout=2.0):
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            if condition():
                return
            time.sleep(0.01)
        self.fail("Timed out waiting for transcription state.")

    def transcript_status(self):
        with self.session_factory() as db:
            transcript = db.query(Transcript).filter(Transcript.lecture_id == self.lecture_id).first()
            return transcript.status if transcript else None

    def test_cancel_stops_active_transcription_and_keeps_cancelled_status(self):
        transcriber.start_transcription(
            self.lecture_id,
            [SimpleNamespace(stored_name="fake.wav")],
        )
        self.wait_until(lambda: self.transcript_status() == "transcribing")

        cancelled = transcriber.cancel_transcription(self.lecture_id)
        self.assertEqual(cancelled.status, "cancelled")
        self.wait_until(lambda: self.lecture_id not in transcriber._jobs)
        time.sleep(0.05)
        self.assertEqual(self.transcript_status(), "cancelled")

    def test_cancel_clears_stale_active_status_without_a_running_job(self):
        with self.session_factory() as db:
            db.add(Transcript(lecture_id=self.lecture_id, status="transcribing", progress=0.4))
            db.commit()

        cancelled = transcriber.cancel_transcription(self.lecture_id)

        self.assertEqual(cancelled.status, "cancelled")
        self.assertEqual(self.transcript_status(), "cancelled")


if __name__ == "__main__":
    unittest.main()
