from dataclasses import dataclass
from app.services.parsing import ParsedUnit

@dataclass
class DocumentChunk:
    position: int
    source_label: str
    content: str

# Aproximación conservadora: ~4 caracteres por token.
# 700 tokens ≈ 2800 caracteres. Solapamiento de 100 tokens ≈ 400 caracteres.
MAX_CHUNK_CHARS = 2800
OVERLAP_CHARS = 400

def chunk_units(units: list[ParsedUnit], filename: str) -> list[DocumentChunk]:
    """
    Genera chunks a partir de las unidades parseadas.
    Regla estricta: un chunk NUNCA cruza los límites de una unidad para que la etiqueta
    de fuente (diapositiva, página, sección) sea 100% exacta.
    Antepone una cabecera con el nombre del documento y la etiqueta.
    """
    chunks: list[DocumentChunk] = []
    position = 0

    for unit in units:
        text = unit.text.strip()
        if not text:
            continue

        header = f"Documento: {filename} | {unit.label}\n\n"

        if len(text) <= MAX_CHUNK_CHARS:
            chunks.append(
                DocumentChunk(
                    position=position,
                    source_label=unit.label,
                    content=f"{header}{text}",
                )
            )
            position += 1
        else:
            # Dividir la unidad larga en sub-chunks con solapamiento
            start = 0
            while start < len(text):
                end = min(start + MAX_CHUNK_CHARS, len(text))

                # Intentar partir por espacio o salto de línea
                if end < len(text):
                    last_space = text.rfind(" ", start + OVERLAP_CHARS, end)
                    if last_space != -1:
                        end = last_space

                chunk_slice = text[start:end].strip()
                if chunk_slice:
                    chunks.append(
                        DocumentChunk(
                            position=position,
                            source_label=unit.label,
                            content=f"{header}{chunk_slice}",
                        )
                    )
                    position += 1

                if end >= len(text):
                    break

                start = max(end - OVERLAP_CHARS, start + 1)

    return chunks
