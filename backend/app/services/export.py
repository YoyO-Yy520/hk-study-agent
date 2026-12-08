import json
import re
from pathlib import Path
from xml.sax.saxutils import escape as escape_xml

from sqlalchemy.orm import Session

from ..config import EXPORT_DIR
from ..models import Annotation, Lecture, Module, Transcript


def _export_content(db: Session, lecture: Lecture) -> list[tuple[str, str]]:
    blocks: list[tuple[str, str]] = [
        ("title", f"{lecture.course.name} · 第 {lecture.week_number} 周 · {lecture.title}")
    ]
    transcript = db.query(Transcript).filter(Transcript.lecture_id == lecture.id).first()
    if transcript and transcript.original_text:
        blocks.append(("heading", "原始逐字稿"))
        blocks.append(("body", transcript.original_text))
    if transcript and transcript.translated_text:
        blocks.append(("heading", "中文翻译"))
        blocks.append(("body", transcript.translated_text))

    annotations = (
        db.query(Annotation)
        .filter(Annotation.lecture_id == lecture.id)
        .order_by(Annotation.created_at)
        .all()
    )
    if annotations:
        blocks.append(("heading", "我的标注与笔记"))
        for index, annotation in enumerate(annotations, start=1):
            quote = annotation.quote or ""
            note = annotation.note or ""
            blocks.append(("body", f"{index}. 原文：{quote}\n   笔记：{note}"))

    modules = db.query(Module).filter(Module.lecture_id == lecture.id).order_by(Module.id).all()
    for module in modules:
        if module.status != "completed" or not module.content:
            continue
        blocks.append(("heading", module.title))
        blocks.append(("body", module.content))

    return blocks


def export_docx(db: Session, lecture: Lecture) -> Path:
    from docx import Document

    document = Document()
    document.add_heading(f"{lecture.course.name} · {lecture.title}", level=0)
    for kind, text in _export_content(db, lecture):
        if kind == "title":
            document.add_heading(text, level=1)
        elif kind == "heading":
            document.add_heading(text, level=2)
        else:
            for paragraph in text.split("\n"):
                document.add_paragraph(paragraph)

    target = EXPORT_DIR / f"lecture_{lecture.id}.docx"
    document.save(str(target))
    return target


def export_pdf(db: Session, lecture: Lecture) -> Path:
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.cidfonts import UnicodeCIDFont
    from reportlab.platypus import PageBreak, Paragraph, SimpleDocTemplate, Spacer

    pdfmetrics.registerFont(UnicodeCIDFont("STSong-Light"))
    styles = getSampleStyleSheet()
    title_style = ParagraphStyle("TitleCN", parent=styles["Title"], fontName="STSong-Light", fontSize=18, leading=24)
    heading_style = ParagraphStyle("HeadingCN", parent=styles["Heading1"], fontName="STSong-Light", fontSize=14, leading=20)
    body_style = ParagraphStyle("BodyCN", parent=styles["BodyText"], fontName="STSong-Light", fontSize=10.5, leading=16)

    target = EXPORT_DIR / f"lecture_{lecture.id}.pdf"
    doc = SimpleDocTemplate(str(target), pagesize=A4)
    story = []
    for kind, text in _export_content(db, lecture):
        if kind == "title":
            story.append(Paragraph(text, title_style))
            story.append(Spacer(1, 12))
        elif kind == "heading":
            story.append(Paragraph(text, heading_style))
            story.append(Spacer(1, 8))
        else:
            for paragraph in text.split("\n"):
                clean = paragraph.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
                story.append(Paragraph(clean, body_style))
            story.append(Spacer(1, 10))
    doc.build(story)
    return target


def export_lecture(db: Session, lecture_id: int, fmt: str) -> Path:
    lecture = db.get(Lecture, lecture_id)
    if not lecture:
        raise ValueError("Lecture not found")
    if fmt == "docx":
        return export_docx(db, lecture)
    if fmt == "pdf":
        return export_pdf(db, lecture)
    raise ValueError("Unsupported export format")


# ---------------------------------------------------------------------------
# 模块级导出：只包含单个复盘模块的内容，与逐字稿导出互相独立
# ---------------------------------------------------------------------------

_HEADING_RE = re.compile(r"^(#{1,6})\s+(.*)$")
_BULLET_RE = re.compile(r"^(\s*)[-*+]\s+(.*)$")
_NUMBER_RE = re.compile(r"^(\s*)(\d+)[.)]\s+(.*)$")
_HR_RE = re.compile(r"^\s*([-*_])(\s*\1){2,}\s*$")
_TABLE_SEP_RE = re.compile(r"^:?-{2,}:?$")
_LINK_RE = re.compile(r"\[([^\]]+)\]\(([^)]+)\)")
_INLINE_RE = re.compile(r"(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)")


def _strip_inline(text: str) -> str:
    """移除行内 Markdown 标记，得到纯文本。"""
    text = _LINK_RE.sub(lambda match: f"{match.group(1)} ({match.group(2)})", text)
    return text.replace("**", "").replace("`", "").strip()


def _inline_segments(text: str) -> list[tuple[str, str]]:
    """把一行 Markdown 拆成 (文本, 样式) 片段，样式为 ''/'bold'/'italic'/'code'。"""
    text = _LINK_RE.sub(lambda match: f"{match.group(1)} ({match.group(2)})", text)
    segments: list[tuple[str, str]] = []
    for part in _INLINE_RE.split(text):
        if not part:
            continue
        if part.startswith("**") and part.endswith("**") and len(part) > 4:
            segments.append((part[2:-2], "bold"))
        elif part.startswith("`") and part.endswith("`") and len(part) > 2:
            segments.append((part[1:-1], "code"))
        elif part.startswith("*") and part.endswith("*") and len(part) > 2:
            segments.append((part[1:-1], "italic"))
        else:
            segments.append((part, ""))
    return segments


def _split_table_row(line: str) -> list[str]:
    return [cell.strip() for cell in line.strip().strip("|").split("|")]


def _is_table_separator(line: str) -> bool:
    cells = [cell for cell in _split_table_row(line) if cell]
    return bool(cells) and all(_TABLE_SEP_RE.match(cell) for cell in cells)


def _markdown_blocks(content: str) -> list[dict]:
    """把 Markdown 内容解析成导出用的块结构。"""
    blocks: list[dict] = []
    lines = content.replace("\r\n", "\n").split("\n")
    index = 0
    in_code = False
    while index < len(lines):
        line = lines[index]
        stripped = line.strip()
        if stripped.startswith("```"):
            in_code = not in_code
            index += 1
            continue
        if in_code:
            blocks.append({"kind": "code", "text": line})
            index += 1
            continue
        if not stripped:
            index += 1
            continue
        heading = _HEADING_RE.match(stripped)
        if heading:
            blocks.append({"kind": "heading", "level": min(len(heading.group(1)), 4), "text": heading.group(2).strip()})
            index += 1
            continue
        if stripped.startswith("|"):
            table_lines = []
            while index < len(lines) and lines[index].strip().startswith("|"):
                table_lines.append(lines[index].strip())
                index += 1
            rows: list[list[str]] = []
            has_header = False
            for table_line in table_lines:
                if _is_table_separator(table_line):
                    has_header = bool(rows)
                    continue
                rows.append(_split_table_row(table_line))
            if rows:
                blocks.append({"kind": "table", "rows": rows, "header": has_header})
            continue
        bullet = _BULLET_RE.match(line)
        if bullet:
            blocks.append({"kind": "bullet", "depth": min(len(bullet.group(1)) // 2, 2), "text": bullet.group(2).strip()})
            index += 1
            continue
        numbered = _NUMBER_RE.match(line)
        if numbered:
            blocks.append(
                {
                    "kind": "numbered",
                    "depth": min(len(numbered.group(1)) // 2, 2),
                    "marker": f"{numbered.group(2)}.",
                    "text": numbered.group(3).strip(),
                }
            )
            index += 1
            continue
        if stripped.startswith(">"):
            blocks.append({"kind": "quote", "text": stripped.lstrip("> ").strip()})
            index += 1
            continue
        if _HR_RE.match(stripped):
            index += 1
            continue
        blocks.append({"kind": "body", "text": stripped})
        index += 1
    return blocks


def _quiz_blocks(content: str) -> list[dict]:
    """把互动问答的 JSON 内容转成可导出的题目结构。"""
    start = content.find("[")
    end = content.rfind("]")
    if start == -1 or end == -1:
        return []
    try:
        data = json.loads(content[start:end + 1])
    except json.JSONDecodeError:
        return []
    if not isinstance(data, list):
        return []
    kind_labels = {
        "choice": "Multiple Choice / 选择题",
        "short_answer": "Short Answer / 简答题",
        "case_analysis": "Case Analysis / 案例分析",
        "essay": "Essay / 论述题",
    }
    blocks: list[dict] = []
    for number, item in enumerate(data, start=1):
        if not isinstance(item, dict):
            continue
        is_choice = item.get("type") != "qa"
        question_kind = "choice" if is_choice else str(item.get("question_kind") or "short_answer")
        label = kind_labels.get(question_kind, kind_labels["short_answer"])
        blocks.append({"kind": "heading", "level": 3, "text": f"第 {number} 题 · Question {number} ({label})"})
        question_en = str(item.get("question_en") or item.get("question") or "").strip()
        question_zh = str(item.get("question_zh") or "").strip()
        if question_en:
            blocks.append({"kind": "body", "text": question_en})
        if question_zh:
            blocks.append({"kind": "body", "text": question_zh})
        options = item.get("options") or []
        options_zh = item.get("options_zh") or []
        correct_index = item.get("correct_index")
        if is_choice and isinstance(options, list):
            for option_index, option in enumerate(options):
                text = str(option).strip()
                if isinstance(options_zh, list) and option_index < len(options_zh):
                    translation = str(options_zh[option_index]).strip()
                    if translation:
                        text += f" / {translation}"
                if option_index == correct_index:
                    text += "（正确答案）"
                blocks.append({"kind": "bullet", "depth": 0, "text": text})
        answer_en = str(item.get("answer_en") or item.get("answer") or "").strip()
        answer_zh = str(item.get("answer_zh") or "").strip()
        if not is_choice and answer_en:
            blocks.append({"kind": "body", "text": f"Reference Answer (English)：{answer_en}"})
        if not is_choice and answer_zh:
            blocks.append({"kind": "body", "text": f"参考答案中文翻译：{answer_zh}"})
        life_examples = item.get("life_examples") or []
        if isinstance(life_examples, list) and life_examples:
            blocks.append({"kind": "body", "text": "Real-life Examples / 生活例子："})
            for example in life_examples:
                if not isinstance(example, dict):
                    continue
                example_en = str(example.get("example_en") or "").strip()
                example_zh = str(example.get("example_zh") or "").strip()
                if example_en:
                    text = example_en + (f" / {example_zh}" if example_zh else "")
                    blocks.append({"kind": "bullet", "depth": 0, "text": text})
        explanation_en = str(item.get("explanation_en") or item.get("explanation") or "").strip()
        explanation_zh = str(item.get("explanation_zh") or "").strip()
        if explanation_en:
            blocks.append({"kind": "body", "text": f"Explanation (English)：{explanation_en}"})
        if explanation_zh:
            blocks.append({"kind": "body", "text": f"解析中文：{explanation_zh}"})
        source = str(item.get("source") or "").strip()
        if source:
            blocks.append({"kind": "body", "text": f"依据：{source}"})
    return blocks


def _module_blocks(module: Module) -> list[dict]:
    content = module.content or ""
    blocks: list[dict]
    if module.module_type == "interactive_quiz":
        quiz_blocks = _quiz_blocks(content)
        if quiz_blocks:
            blocks = quiz_blocks
        else:
            blocks = _markdown_blocks(content)
    elif module.module_type == "vocabulary_extraction":
        count = 0
        try:
            count = int(json.loads(content).get("count", 0))
        except (json.JSONDecodeError, AttributeError, TypeError, ValueError):
            count = 0
        blocks = [{"kind": "body", "text": f"本课已提取词汇 {count} 个，可在「词汇库」中查看和复习。"}]
    else:
        blocks = _markdown_blocks(content)
    if not blocks:
        blocks = [{"kind": "body", "text": _strip_inline(content)}]
    if module.highlights:
        blocks.append({"kind": "heading", "level": 2, "text": "高亮词汇 / Highlighted Words"})
        for highlight in module.highlights:
            blocks.append({"kind": "bullet", "depth": 0, "text": highlight.quote})
    return blocks


def _module_context_line(module: Module) -> str:
    lecture = module.lecture
    return f"{lecture.course.name} · 第 {lecture.week_number} 周 · {lecture.title}"


def _pdf_inline(text: str) -> str:
    # STSong-Light 等 CID 字体不含 emoji/非 BMP 字形，先剥离避免排版异常
    text = "".join(ch for ch in text if ord(ch) <= 0xFFFF and not 0xFE00 <= ord(ch) <= 0xFE0F)
    parts = []
    for segment, style in _inline_segments(text):
        escaped = escape_xml(segment)
        if style == "bold":
            parts.append(f"<b>{escaped}</b>")
        elif style == "italic":
            parts.append(f"<i>{escaped}</i>")
        else:
            parts.append(escaped)
    return "".join(parts)


def export_module_docx(db: Session, module: Module) -> Path:
    from docx import Document
    from docx.shared import Pt

    document = Document()
    document.add_heading(module.title or "复盘模块", level=0)
    document.add_paragraph(_module_context_line(module))

    for block in _module_blocks(module):
        kind = block["kind"]
        if kind == "heading":
            document.add_heading(_strip_inline(block["text"]), level=min(block["level"], 4))
        elif kind == "body":
            _docx_add_runs(document.add_paragraph(), block["text"])
        elif kind in {"bullet", "numbered"}:
            if kind == "bullet":
                style = ["List Bullet", "List Bullet 2", "List Bullet 3"][block.get("depth", 0)]
                paragraph = document.add_paragraph(style=style)
            else:
                paragraph = document.add_paragraph()
                paragraph.paragraph_format.left_indent = Pt(18 + block.get("depth", 0) * 18)
                _docx_add_runs(paragraph, f"{block.get('marker', '')} {block['text']}".strip())
                continue
            _docx_add_runs(paragraph, block["text"])
        elif kind == "quote":
            paragraph = document.add_paragraph()
            paragraph.paragraph_format.left_indent = 24
            _docx_add_runs(paragraph, block["text"])
            for run in paragraph.runs:
                run.italic = True
        elif kind == "code":
            _docx_add_runs(document.add_paragraph(), block["text"])
        elif kind == "table":
            _docx_add_table(document, block["rows"], block.get("header", False))

    target = EXPORT_DIR / f"module_{module.id}.docx"
    document.save(str(target))
    return target


def _docx_add_runs(paragraph, text: str) -> None:
    for segment, style in _inline_segments(text):
        run = paragraph.add_run(segment)
        if style == "bold":
            run.bold = True
        elif style == "italic":
            run.italic = True
        elif style == "code":
            run.font.name = "Consolas"


def _docx_add_table(document, rows: list[list[str]], header: bool) -> None:
    column_count = max(len(row) for row in rows)
    rows = [row + [""] * (column_count - len(row)) for row in rows]
    table = document.add_table(rows=len(rows), cols=column_count)
    table.style = "Table Grid"
    for row_index, row in enumerate(rows):
        for column_index, cell_text in enumerate(row):
            paragraph = table.cell(row_index, column_index).paragraphs[0]
            _docx_add_runs(paragraph, cell_text)
            if header and row_index == 0:
                for run in paragraph.runs:
                    run.bold = True


def export_module_pdf(db: Session, module: Module) -> Path:
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.cidfonts import UnicodeCIDFont
    from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

    pdfmetrics.registerFont(UnicodeCIDFont("STSong-Light"))
    pdfmetrics.registerFontFamily(
        "STSong-Light",
        normal="STSong-Light",
        bold="STSong-Light",
        italic="STSong-Light",
        boldItalic="STSong-Light",
    )
    styles = getSampleStyleSheet()
    title_style = ParagraphStyle("ModuleTitleCN", parent=styles["Title"], fontName="STSong-Light", fontSize=18, leading=24)
    context_style = ParagraphStyle("ModuleContextCN", parent=styles["Normal"], fontName="STSong-Light", fontSize=9.5, leading=14, textColor=colors.HexColor("#64748b"))
    heading_styles = {
        1: ParagraphStyle("ModuleH1CN", parent=styles["Heading1"], fontName="STSong-Light", fontSize=15, leading=21, spaceBefore=10, spaceAfter=6),
        2: ParagraphStyle("ModuleH2CN", parent=styles["Heading1"], fontName="STSong-Light", fontSize=13, leading=19, spaceBefore=9, spaceAfter=5),
        3: ParagraphStyle("ModuleH3CN", parent=styles["Heading1"], fontName="STSong-Light", fontSize=11.5, leading=17, spaceBefore=7, spaceAfter=4),
        4: ParagraphStyle("ModuleH4CN", parent=styles["Heading1"], fontName="STSong-Light", fontSize=10.5, leading=16, spaceBefore=6, spaceAfter=3),
    }
    body_style = ParagraphStyle("ModuleBodyCN", parent=styles["BodyText"], fontName="STSong-Light", fontSize=10.5, leading=16, spaceAfter=4)
    quote_style = ParagraphStyle("ModuleQuoteCN", parent=body_style, leftIndent=14, textColor=colors.HexColor("#475569"))
    cell_style = ParagraphStyle("ModuleCellCN", parent=body_style, fontSize=9, leading=13, spaceAfter=0)
    cell_header_style = ParagraphStyle("ModuleCellHeaderCN", parent=cell_style, textColor=colors.HexColor("#1e293b"), backColor=colors.HexColor("#eef2ff"))

    target = EXPORT_DIR / f"module_{module.id}.pdf"
    document = SimpleDocTemplate(str(target), pagesize=A4)
    story = [Paragraph(_pdf_inline(module.title or "复盘模块"), title_style), Paragraph(_pdf_inline(_module_context_line(module)), context_style), Spacer(1, 10)]

    for block in _module_blocks(module):
        kind = block["kind"]
        if kind == "heading":
            story.append(Paragraph(_pdf_inline(block["text"]), heading_styles[min(block["level"], 4)]))
        elif kind == "body":
            story.append(Paragraph(_pdf_inline(block["text"]), body_style))
        elif kind in {"bullet", "numbered"}:
            indent = 14 + block.get("depth", 0) * 12
            style = ParagraphStyle("ModuleBulletCN", parent=body_style, leftIndent=indent, bulletIndent=max(indent - 11, 0))
            marker = "•" if kind == "bullet" else block.get("marker", "•")
            story.append(Paragraph(_pdf_inline(block["text"]), style, bulletText=marker))
        elif kind == "quote":
            story.append(Paragraph(_pdf_inline(block["text"]), quote_style))
        elif kind == "code":
            story.append(Paragraph(_pdf_inline(block["text"]), quote_style))
        elif kind == "table":
            table = _pdf_table(block["rows"], block.get("header", False), A4[0] - 144, cell_style, cell_header_style, Table, TableStyle, colors, Paragraph)
            if table is not None:
                story.append(table)
                story.append(Spacer(1, 8))

    document.build(story)
    return target


def _pdf_table(rows, header, width, cell_style, header_style, Table, TableStyle, colors, Paragraph):
    column_count = max(len(row) for row in rows)
    rows = [row + [""] * (column_count - len(row)) for row in rows]
    weights = []
    for column in range(column_count):
        longest = max(len(row[column]) for row in rows)
        weights.append(min(max(longest, 4), 36))
    total_weight = sum(weights)
    widths = [max(width * weight / total_weight, 34) for weight in weights]
    scale = width / sum(widths)
    widths = [column_width * scale for column_width in widths]

    data = []
    for row_index, row in enumerate(rows):
        style = header_style if header and row_index == 0 else cell_style
        data.append([Paragraph(_pdf_inline(cell) or " ", style) for cell in row])

    table = Table(data, colWidths=widths, repeatRows=1 if header else 0)
    commands = [
        ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#cbd5e1")),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LEFTPADDING", (0, 0), (-1, -1), 4),
        ("RIGHTPADDING", (0, 0), (-1, -1), 4),
        ("TOPPADDING", (0, 0), (-1, -1), 3),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
    ]
    if header:
        commands.append(("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#eef2ff")))
    table.setStyle(TableStyle(commands))
    return table


def export_module(db: Session, module_id: int, fmt: str) -> Path:
    module = db.get(Module, module_id)
    if not module:
        raise ValueError("Module not found")
    if fmt == "docx":
        return export_module_docx(db, module)
    if fmt == "pdf":
        return export_module_pdf(db, module)
    raise ValueError("Unsupported export format")
