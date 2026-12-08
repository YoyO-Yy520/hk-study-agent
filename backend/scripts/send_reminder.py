import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.database import SessionLocal
from app.services.email_reminder import send_daily_reminder

if __name__ == "__main__":
    with SessionLocal() as db:
        result = send_daily_reminder(db)
        print(result)