import difflib
import re
import unicodedata
from datetime import datetime
from typing import Any
from app.models import Question, Answer, SourceRef

def strip_accents_and_normalize(text: str) -> str:
    """Normaliza texto: minúsculas, sin tildes ni caracteres especiales, sin espacios dobles."""
    text = unicodedata.normalize("NFKD", text).encode("ASCII", "ignore").decode("utf-8")
    return re.sub(r"\s+", " ", text.strip().lower())

def find_best_matching_option(target: str, options: list[str], cutoff: float = 0.85) -> str | None:
    norm_target = strip_accents_and_normalize(target)

    # 1. Coincidencia exacta tras normalización
    for opt in options:
        if strip_accents_and_normalize(opt) == norm_target:
            return opt

    # 2. Coincidencia difusa con difflib
    normalized_options = {strip_accents_and_normalize(opt): opt for opt in options}
    matches = difflib.get_close_matches(norm_target, list(normalized_options.keys()), n=1, cutoff=cutoff)
    if matches:
        return normalized_options[matches[0]]

def sanitize_human_text(s: str) -> str:
    """Elimina patrones delatores de IA (guiones largos, comillas tipográficas, punto y coma formal)."""
    if not isinstance(s, str):
        return s

    # 1. Reemplazar guiones largos/medios aclaratorios —aclaración— por paréntesis (aclaración) o comas
    s = re.sub(r'\s*—\s*([^—]+?)\s*—\s*', r' (\1) ', s)
    s = re.sub(r'\s*–\s*([^–]+?)\s*–\s*', r' (\1) ', s)

    # 2. Guiones largos/medios sueltos por coma o guion estándar
    s = s.replace('—', ', ').replace('–', ', ')

    # 3. Comillas tipográficas curvas por comillas estándar
    s = s.replace('“', '"').replace('”', '"').replace('‘', "'").replace('’', "'")

    # 4. Limpiar punto y coma formal innecesario en párrafos casuales
    s = s.replace(';', ',')

    # 5. Limpiar comas duplicadas o signos dobles producidos por reemplazo
    s = re.sub(r'\s*,\s*,+', ', ', s)
    s = re.sub(r'\s*,\s*\.', '.', s)
    s = re.sub(r'\(\s+', '(', s)
    s = re.sub(r'\s+\)', ')', s)
    s = re.sub(r'\s+', ' ', s).strip()
    return s

def validate_answer(question: Question, raw_answer: dict[str, Any], sources: list[SourceRef]) -> Answer:
    q_id = question.id
    raw_val = raw_answer.get("value")
    raw_conf = raw_answer.get("confidence", 0.0)
    raw_note = raw_answer.get("note")

    # Clamping de confianza
    confidence = max(0.0, min(1.0, float(raw_conf) if isinstance(raw_conf, (int, float)) else 0.0))

    # Campos no soportados o sensibles: siempre null
    if question.type in ("file_upload", "unknown") or raw_val is None:
        return Answer(
            question_id=q_id,
            value=None,
            confidence=0.0,
            sources=[],
            note=raw_note or "Sin respaldo suficiente en los documentos o perfil.",
        )

    # Validación por tipo
    if question.type in ("multiple_choice", "dropdown"):
        options = question.options or []
        if not options:
            return Answer(question_id=q_id, value=None, confidence=0.0, sources=[], note="Pregunta sin opciones válidas.")

        matched = find_best_matching_option(str(raw_val), options)
        if matched:
            return Answer(question_id=q_id, value=matched, confidence=confidence, sources=sources, note=raw_note)
        else:
            return Answer(
                question_id=q_id,
                value=None,
                confidence=0.0,
                sources=[],
                note="La respuesta no coincide con ninguna opción.",
            )

    elif question.type == "checkboxes":
        options = question.options or []
        if not options:
            return Answer(question_id=q_id, value=None, confidence=0.0, sources=[], note="Pregunta sin opciones válidas.")

        raw_list = raw_val if isinstance(raw_val, list) else [str(raw_val)]
        valid_items: list[str] = []

        for item in raw_list:
            matched = find_best_matching_option(str(item), options)
            if matched and matched not in valid_items:
                valid_items.append(matched)

        if valid_items:
            return Answer(question_id=q_id, value=valid_items, confidence=confidence, sources=sources, note=raw_note)
        else:
            return Answer(
                question_id=q_id,
                value=None,
                confidence=0.0,
                sources=[],
                note="Ninguna opción seleccionada coincide con las permitidas.",
            )

    elif question.type == "linear_scale":
        min_v = question.scale.min if question.scale else 1
        max_v = question.scale.max if question.scale else 5
        try:
            val_int = int(str(raw_val).strip())
            if min_v <= val_int <= max_v:
                return Answer(question_id=q_id, value=str(val_int), confidence=confidence, sources=sources, note=raw_note)
            else:
                return Answer(
                    question_id=q_id,
                    value=None,
                    confidence=0.0,
                    sources=[],
                    note=f"Valor fuera del rango [{min_v}, {max_v}].",
                )
        except ValueError:
            return Answer(question_id=q_id, value=None, confidence=0.0, sources=[], note="Valor numérico inválido para escala.")

    elif question.type == "date":
        val_str = str(raw_val).strip()
        try:
            datetime.strptime(val_str, "%Y-%m-%d")
            return Answer(question_id=q_id, value=val_str, confidence=confidence, sources=sources, note=raw_note)
        except ValueError:
            return Answer(question_id=q_id, value=None, confidence=0.0, sources=[], note="Formato de fecha inválido (debe ser YYYY-MM-DD).")

    elif question.type == "time":
        val_str = str(raw_val).strip()
        try:
            datetime.strptime(val_str, "%H:%M")
            return Answer(question_id=q_id, value=val_str, confidence=confidence, sources=sources, note=raw_note)
        except ValueError:
            return Answer(question_id=q_id, value=None, confidence=0.0, sources=[], note="Formato de hora inválido (debe ser HH:MM).")

    elif question.type in ("grid_single", "grid_multi"):
        if isinstance(raw_val, str):
            try:
                import json
                raw_val = json.loads(raw_val)
            except Exception:
                pass

        if not isinstance(raw_val, dict) or not question.grid:
            return Answer(question_id=q_id, value=None, confidence=0.0, sources=[], note="Formato de cuadrícula inválido.")

        valid_rows = set(strip_accents_and_normalize(r) for r in question.grid.rows)
        col_map = {strip_accents_and_normalize(c): c for c in question.grid.columns}
        cleaned_grid: dict[str, Any] = {}

        for r_name, r_val in raw_val.items():
            norm_r = strip_accents_and_normalize(r_name)
            # Buscar fila original correspondiente
            orig_row = next((r for r in question.grid.rows if strip_accents_and_normalize(r) == norm_r), None)
            if not orig_row:
                continue

            if question.type == "grid_single":
                matched_col = find_best_matching_option(str(r_val), question.grid.columns)
                if matched_col:
                    cleaned_grid[orig_row] = matched_col
            else:
                items = r_val if isinstance(r_val, list) else [str(r_val)]
                matched_cols = [find_best_matching_option(str(item), question.grid.columns) for item in items]
                filtered_cols = [c for c in matched_cols if c]
                if filtered_cols:
                    cleaned_grid[orig_row] = filtered_cols

        if cleaned_grid:
            return Answer(question_id=q_id, value=cleaned_grid, confidence=confidence, sources=sources, note=raw_note)
        else:
            return Answer(question_id=q_id, value=None, confidence=0.0, sources=[], note="Cuadrícula sin correspondencias válidas.")

    # short_text y paragraph
    text_val = sanitize_human_text(str(raw_val).strip()[:2000])
    return Answer(question_id=q_id, value=text_val, confidence=confidence, sources=sources, note=raw_note)
