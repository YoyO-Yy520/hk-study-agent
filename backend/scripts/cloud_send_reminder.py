import json
import sys
from pathlib import Path
from urllib import parse, request

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from app.services.cloud_sync import load_cloud_config
from app.services.email_reminder import load_email_config, send_reminder_email


def main() -> None:
    cloud = load_cloud_config()
    email = load_email_config()
    user_key = cloud["SUPABASE_USER_KEY"]
    query = parse.urlencode({"user_key": f"eq.{user_key}", "select": "payload"})
    req = request.Request(
        f"{cloud['SUPABASE_URL'].rstrip('/')}/rest/v1/vocabulary_snapshots?{query}",
        headers={"apikey": cloud["SUPABASE_ANON_KEY"], "Authorization": f"Bearer {cloud['SUPABASE_ANON_KEY']}"},
    )
    with request.urlopen(req, timeout=60) as response:
        rows = json.loads(response.read().decode("utf-8"))
    if not rows:
        raise RuntimeError("No vocabulary snapshot found")
    words = rows[0].get("payload", {}).get("words", [])
    counts = {
        "new_words": sum(1 for word in words if word.get("status") == "new"),
        "review_words": sum(1 for word in words if word.get("status") in {"learning", "review"}),
        "weak_words": sum(1 for word in words if int(word.get("mastery_level") or 0) < 60),
    }
    print(send_reminder_email(email, counts))


if __name__ == "__main__":
    main()