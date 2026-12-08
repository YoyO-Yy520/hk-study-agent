from pathlib import Path
from typing import Any

from ..config import DATA_DIR
from .ocr import extract_ocr_blocks, ocr_text


def _pdf_text_with_ocr(path: str) -> list[dict[str, Any]]:
    try:
        import fitz
    except Exception:
        return [{"page": 1, "text": "", "blocks": []}]

    blocks_out = []
    with fitz.open(path) as doc:
        for page_index, page in enumerate(doc, start=1):
            text = page.get_text("text").strip()
            blocks = []
            if text:
                blocks.append({"text": text, "bbox": [0, 0, page.rect.width, page.rect.height], "page": page_index})
            else:
                pix = page.get_pixmap(dpi=180)
                temp = DATA_DIR / f"_ocr_page_{page_index}.png"
                pix.save(str(temp))
                ocr_blocks = extract_ocr_blocks(str(temp))
                blocks = [{**block, "page": page_index} for block in ocr_blocks]
                temp.unlink(missing_ok=True)
            blocks_out.append({"page": page_index, "text": "\n".join(b["text"] for b in blocks), "blocks": blocks})
    return blocks_out


def extract_document(path: str, kind: str) -> dict[str, Any]:
    ext = Path(path).suffix.lower()
    try:
        if ext == ".pdf":
            pages = _pdf_text_with_ocr(path)
            text = "\n\n".join(page["text"] for page in pages)
            return {"text": text, "pages": pages}
        if ext == ".docx":
            from docx import Document

            doc = Document(path)
            text = "\n".join(p.text for p in doc.paragraphs if p.text.strip())
            return {"text": text, "pages": [{"page": 1, "text": text, "blocks": []}]}
        if ext == ".pptx":
            from pptx import Presentation

            prs = Presentation(path)
            slides = []
            for index, slide in enumerate(prs.slides, start=1):
                parts = []
                for shape in slide.shapes:
                    if hasattr(shape, "text") and shape.text.strip():
                        parts.append(shape.text.strip())
                text = "\n".join(parts)
                slides.append({"page": index, "text": text, "blocks": []})
            return {"text": "\n\n".join(s["text"] for s in slides), "pages": slides}
        if ext in {".png", ".jpg", ".jpeg", ".webp", ".bmp", ".tif", ".tiff"}:
            text = ocr_text(path)
            return {"text": text, "pages": [{"page": 1, "text": text, "blocks": []}]}
        if ext in {".txt", ".md"}:
            text = Path(path).read_text(encoding="utf-8", errors="ignore")
            return {"text": text, "pages": [{"page": 1, "text": text, "blocks": []}]}
    except Exception:
        return {"text": "", "pages": [], "error": "extraction_failed"}

    return {"text": "", "pages": []}
