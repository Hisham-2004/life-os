"""Text extraction for document understanding (best effort, no network)."""
import csv
import json


def extract_text(path: str, ext: str) -> str:
    ext = ext.lower().lstrip(".")
    if ext in ("txt", "md"):
        with open(path, "r", encoding="utf-8", errors="replace") as fh:
            return fh.read()
    if ext == "json":
        with open(path, "r", encoding="utf-8", errors="replace") as fh:
            try:
                return json.dumps(json.load(fh), indent=2, ensure_ascii=False)
            except json.JSONDecodeError:
                fh.seek(0)
                return fh.read()
    if ext == "csv":
        with open(path, "r", encoding="utf-8", errors="replace", newline="") as fh:
            return "\n".join(" | ".join(row) for row in csv.reader(fh))
    if ext == "pdf":
        from pypdf import PdfReader
        reader = PdfReader(path)
        return "\n\n".join(f"[Page {i + 1}]\n{(p.extract_text() or '').strip()}" for i, p in enumerate(reader.pages))
    if ext == "docx":
        import docx
        d = docx.Document(path)
        parts = [p.text for p in d.paragraphs]
        for t in d.tables:
            for row in t.rows:
                parts.append(" | ".join(c.text for c in row.cells))
        return "\n".join(parts)
    if ext == "pptx":
        from pptx import Presentation
        out = []
        for i, slide in enumerate(Presentation(path).slides, 1):
            texts = [sh.text_frame.text for sh in slide.shapes if sh.has_text_frame]
            out.append(f"[Slide {i}]\n" + "\n".join(texts))
        return "\n\n".join(out)
    if ext == "xlsx":
        import openpyxl
        wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
        out = []
        for ws in wb.worksheets:
            out.append(f"[Sheet {ws.title}]")
            for row in ws.iter_rows(values_only=True):
                if any(v is not None for v in row):
                    out.append(" | ".join("" if v is None else str(v) for v in row))
        return "\n".join(out)
    return ""
