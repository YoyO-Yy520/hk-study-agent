from pathlib import Path
from typing import Any

from ..config import MODEL_CACHE_DIR


_engine = None


def _get_engine():
    global _engine
    if _engine is not None:
        return _engine
    try:
        from rapidocr_onnxruntime import RapidOCR

        _engine = RapidOCR()
    except Exception:
        _engine = False
    return _engine


def extract_ocr_blocks(image_path: str) -> list[dict[str, Any]]:
    engine = _get_engine()
    if not engine:
        return []

    result, _ = engine(str(image_path))
    if not result:
        return []

    blocks = []
    for item in result:
        box, text, score = item[0], item[1], float(item[2])
        if not text:
            continue
        x_values = [float(point[0]) for point in box]
        y_values = [float(point[1]) for point in box]
        blocks.append(
            {
                "text": text,
                "score": score,
                "bbox": [
                    min(x_values),
                    min(y_values),
                    max(x_values),
                    max(y_values),
                ],
            }
        )
    return blocks


def ocr_text(image_path: str) -> str:
    blocks = extract_ocr_blocks(image_path)
    return "\n".join(block["text"] for block in blocks)
