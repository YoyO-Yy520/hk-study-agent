from sqlalchemy.orm import Session

from ..models import Setting


DEFAULTS = {
    "openai_api_key": "",
    "openai_base_url": "",
    "openai_model": "gpt-5.6-terra",
    "chat_model": "",
    "whisper_model": "small",
    "whisper_language": "auto",
    "enable_web_search": "true",
    "hf_token": "",
}


def get_setting(db: Session, key: str) -> str:
    row = db.get(Setting, key)
    return row.value if row else DEFAULTS.get(key, "")


def set_setting(db: Session, key: str, value: str) -> None:
    row = db.get(Setting, key)
    if row:
        row.value = value
    else:
        db.add(Setting(key=key, value=value))
    db.commit()


def get_settings_dict(db: Session) -> dict[str, str]:
    result = {}
    for key, default in DEFAULTS.items():
        row = db.get(Setting, key)
        result[key] = row.value if row else default
    return result
