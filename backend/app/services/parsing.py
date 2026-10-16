import io
from dataclasses import dataclass
from pptx import Presentation
from pypdf import PdfReader
from docx import Document

@dataclass
class ParsedUnit:
    label: str
    text: str

def parse_pptx(file_bytes: bytes) -> list[ParsedUnit]:
    prs = Presentation(io.BytesIO(file_bytes))
    units: list[ParsedUnit] = []

    for idx, slide in enumerate(prs.slides, start=1):
        texts: list[str] = []

        # 1. Textos de formas
        for shape in slide.shapes:
            if shape.has_text_frame:
                for paragraph in shape.text_frame.paragraphs:
                    line = paragraph.text.strip()
                    if line:
                        texts.append(line)

            # 2. Textos de tablas
            if shape.has_table:
                for row in shape.table.rows:
                    row_texts = [cell.text.strip() for cell in row.cells if cell.text.strip()]
                    if row_texts:
                        texts.append(" | ".join(row_texts))

        # 3. Notas del orador
        if slide.has_notes_slide and slide.notes_slide.notes_text_frame:
            notes = slide.notes_slide.notes_text_frame.text.strip()
            if notes:
                texts.append(f"[Notas del orador: {notes}]")

        slide_text = "\n".join(texts).strip()
        if slide_text:
            units.append(ParsedUnit(label=f"Diapositiva {idx}", text=slide_text))

    return units

def parse_pdf(file_bytes: bytes) -> list[ParsedUnit]:
    reader = PdfReader(io.BytesIO(file_bytes))
    units: list[ParsedUnit] = []
    skipped_count = 0

    for idx, page in enumerate(reader.pages, start=1):
        text = (page.extract_text() or "").strip()
        if text:
            # Detectar si la primera línea representativa es un título de diapositiva/sección
            lines = [line.strip() for line in text.split("\n") if line.strip()]
            title_part = ""
            for line in lines[:2]:
                if len(line) <= 60 and not line.isdigit() and not line.startswith("http"):
                    title_part = f" ({line})"
                    break

            label = f"Página {idx}{title_part}"
            units.append(ParsedUnit(label=label, text=text))
        else:
            skipped_count += 1

    if not units:
        raise ValueError("El documento no tiene texto extraíble (posible PDF escaneado).")

    return units

def parse_docx(file_bytes: bytes) -> list[ParsedUnit]:
    doc = Document(io.BytesIO(file_bytes))
    units: list[ParsedUnit] = []

    current_label = "Sección 1"
    current_paras: list[str] = []
    section_idx = 1

    for para in doc.paragraphs:
        text = para.text.strip()
        if not text:
            continue

        if para.style and para.style.name and para.style.name.startswith("Heading"):
            if current_paras:
                units.append(ParsedUnit(label=current_label, text="\n".join(current_paras)))
                current_paras = []
            section_idx += 1
            current_label = text if text else f"Sección {section_idx}"
        else:
            current_paras.append(text)
            if len(current_paras) >= 15:
                units.append(ParsedUnit(label=current_label, text="\n".join(current_paras)))
                current_paras = []
                section_idx += 1
                current_label = f"Sección {section_idx}"

    if current_paras:
        units.append(ParsedUnit(label=current_label, text="\n".join(current_paras)))

    # Tablas en docx
    for t_idx, table in enumerate(doc.tables, start=1):
        table_rows: list[str] = []
        for row in table.rows:
            row_cells = [cell.text.strip() for cell in row.cells if cell.text.strip()]
            if row_cells:
                table_rows.append(" | ".join(row_cells))
        if table_rows:
            units.append(ParsedUnit(label=f"Tabla {t_idx}", text="\n".join(table_rows)))

    return units

def parse_plain_text(file_bytes: bytes, encoding: str = "utf-8") -> list[ParsedUnit]:
    try:
        content = file_bytes.decode(encoding)
    except UnicodeDecodeError:
        content = file_bytes.decode("latin-1")

    content = content.strip()
    if not content:
        return []

    # Dividir en bloques de aproximadamente 1500 caracteres
    block_size = 1500
    units: list[ParsedUnit] = []
    start = 0
    block_num = 1

    while start < len(content):
        end = min(start + block_size, len(content))
        # Intentar cortar por salto de línea
        if end < len(content):
            newline_pos = content.rfind("\n", start, end)
            if newline_pos > start + 500:
                end = newline_pos + 1

        chunk_text = content[start:end].strip()
        if chunk_text:
            units.append(ParsedUnit(label=f"Bloque {block_num}", text=chunk_text))
            block_num += 1
        start = end

    return units

def parse_document(file_bytes: bytes, filename: str) -> list[ParsedUnit]:
    lower_name = filename.lower()
    if lower_name.endswith(".pptx"):
        units = parse_pptx(file_bytes)
    elif lower_name.endswith(".pdf"):
        units = parse_pdf(file_bytes)
    elif lower_name.endswith(".docx"):
        units = parse_docx(file_bytes)
    elif lower_name.endswith(".txt") or lower_name.endswith(".md"):
        units = parse_plain_text(file_bytes)
    else:
        raise ValueError(f"Extensión no soportada para el archivo: {filename}")

    if not units:
        raise ValueError("El documento no tiene texto extraíble (posible PDF escaneado).")

    return units
