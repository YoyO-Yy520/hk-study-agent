import mimetypes
import sys
from pathlib import Path
from urllib import error, request

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from app.services.cloud_sync import load_cloud_config

DIST = Path(r"D:\港硕教秘\frontend\dist-app")


def ensure_bucket(config: dict[str, str]) -> None:
    body = b'{"id":"app","name":"app","public":true}'
    req = request.Request(
        config["SUPABASE_URL"].rstrip("/") + "/storage/v1/bucket",
        data=body,
        method="POST",
        headers={
            "apikey": config["SUPABASE_SERVICE_ROLE_KEY"],
            "Authorization": f"Bearer {config['SUPABASE_SERVICE_ROLE_KEY']}",
            "Content-Type": "application/json",
        },
    )
    try:
        with request.urlopen(req, timeout=30):
            pass
    except error.HTTPError as exc:
        if exc.code not in (400, 409):
            raise


def upload(config: dict[str, str], path: Path) -> None:
    relative = path.relative_to(DIST).as_posix()
    content_type = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
    data = path.read_bytes()
    req = request.Request(
        config["SUPABASE_URL"].rstrip("/") + f"/storage/v1/object/app/{relative}",
        data=data,
        method="POST",
        headers={
            "apikey": config["SUPABASE_SERVICE_ROLE_KEY"],
            "Authorization": f"Bearer {config['SUPABASE_SERVICE_ROLE_KEY']}",
            "Content-Type": content_type,
            "x-upsert": "true",
        },
    )
    with request.urlopen(req, timeout=60):
        pass


def main() -> None:
    config = load_cloud_config()
    ensure_bucket(config)
    for path in DIST.rglob("*"):
        if path.is_file():
            upload(config, path)
    print("uploaded", sum(1 for path in DIST.rglob("*") if path.is_file()))


if __name__ == "__main__":
    main()