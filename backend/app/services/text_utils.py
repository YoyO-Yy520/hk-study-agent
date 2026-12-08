import re

from opencc import OpenCC


_cc = OpenCC("t2s")


def simplify_chinese(text: str) -> str:
    if not text:
        return text
    try:
        return _cc.convert(text)
    except Exception:
        return text


def normalize_term(term: str) -> str:
    value = term.strip().lower()
    value = re.sub(r"[^a-z0-9\u4e00-\u9fff\s\-']", "", value)
    return re.sub(r"\s+", " ", value).strip()