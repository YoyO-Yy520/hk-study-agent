from pathlib import Path


BASE_DIR = Path(__file__).resolve().parents[1]
DATA_DIR = BASE_DIR / "data"
MODEL_CACHE_DIR = Path("C:/Users/13613/Documents/Codex/2026-09-05/wo/backend_runtime/models_cache")
UPLOAD_DIR = DATA_DIR / "uploads"
EXPORT_DIR = DATA_DIR / "exports"

for path in (DATA_DIR, MODEL_CACHE_DIR, UPLOAD_DIR, EXPORT_DIR):
    path.mkdir(parents=True, exist_ok=True)

DATABASE_URL = f"sqlite:///{DATA_DIR / 'study_agent.db'}"


class Settings:
    app_name: str = "Hong Kong Study Agent"
    default_whisper_model: str = "small"
    default_ocr_enabled: bool = True


settings = Settings()
