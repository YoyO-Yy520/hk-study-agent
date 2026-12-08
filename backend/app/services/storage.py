from pathlib import Path
from uuid import uuid4

from ..config import UPLOAD_DIR


AUDIO_EXTENSIONS = {".mp3", ".wav", ".m4a", ".aac", ".flac", ".ogg", ".wma", ".amr"}
DOCUMENT_EXTENSIONS = {".pdf", ".doc", ".docx", ".ppt", ".pptx", ".txt", ".md"}
IMAGE_EXTENSIONS = {".png", ".jpg", ".jpeg", ".webp", ".bmp", ".tif", ".tiff"}


def classify_file(name: str) -> str:
    ext = Path(name).suffix.lower()
    if ext in AUDIO_EXTENSIONS:
        return "audio"
    if ext in IMAGE_EXTENSIONS:
        return "image"
    return "document"


def save_upload(upload_file, lecture_id: int) -> tuple[str, str, int]:
    original_name = upload_file.filename or "upload"
    kind = classify_file(original_name)
    ext = Path(original_name).suffix.lower()
    stored_name = f"{uuid4().hex}{ext}"
    lecture_dir = UPLOAD_DIR / str(lecture_id)
    lecture_dir.mkdir(parents=True, exist_ok=True)
    target = lecture_dir / stored_name

    size = 0
    with target.open("wb") as out:
        while chunk := upload_file.file.read(1024 * 1024):
            out.write(chunk)
            size += len(chunk)

    return stored_name, kind, size


def asset_path(lecture_id: int, stored_name: str) -> Path:
    return UPLOAD_DIR / str(lecture_id) / stored_name
