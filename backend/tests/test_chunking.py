from app.services.parsing import ParsedUnit
from app.services.chunking import chunk_units, MAX_CHUNK_CHARS, OVERLAP_CHARS

def test_chunking_short_units():
    units = [
        ParsedUnit(label="Diapositiva 1", text="Texto corto de la diapositiva 1"),
        ParsedUnit(label="Diapositiva 2", text="Texto corto de la diapositiva 2"),
    ]
    chunks = chunk_units(units, "Tema1.pptx")

    assert len(chunks) == 2
    assert chunks[0].source_label == "Diapositiva 1"
    assert chunks[0].position == 0
    assert "Documento: Tema1.pptx | Diapositiva 1" in chunks[0].content
    assert "Texto corto de la diapositiva 1" in chunks[0].content

    assert chunks[1].source_label == "Diapositiva 2"
    assert chunks[1].position == 1
    assert "Documento: Tema1.pptx | Diapositiva 2" in chunks[1].content
    assert "Texto corto de la diapositiva 2" in chunks[1].content

def test_chunking_never_crosses_units():
    # Asegura que ninguna información de la unidad 1 se mezcle con la unidad 2
    units = [
        ParsedUnit(label="Página 1", text="Contenido exclusivo de página 1."),
        ParsedUnit(label="Página 2", text="Contenido exclusivo de página 2."),
    ]
    chunks = chunk_units(units, "Documento.pdf")

    assert len(chunks) == 2
    assert "página 2" not in chunks[0].content
    assert "página 1" not in chunks[1].content

def test_chunking_long_unit_with_overlap():
    # Crear un texto largo que requiera múltiples chunks
    repeated_phrase = "Este es un fragmento de texto extenso diseñado para probar el algoritmo de chunking con solapamiento. "
    long_text = repeated_phrase * 60  # ~6000 caracteres

    units = [
        ParsedUnit(label="Sección Principal", text=long_text),
    ]
    chunks = chunk_units(units, "Informe.docx")

    assert len(chunks) > 1
    for c in chunks:
        assert c.source_label == "Sección Principal"
        assert "Documento: Informe.docx | Sección Principal" in c.content
        assert len(c.content) <= MAX_CHUNK_CHARS + 200

    # Verificar que existe solapamiento entre chunks consecutivos
    # Buscamos una subsecuencia de texto al final del primer chunk en el inicio del segundo chunk
    raw_content_1 = chunks[0].content.split("\n\n", 1)[1]
    raw_content_2 = chunks[1].content.split("\n\n", 1)[1]

    tail_words = raw_content_1[-200:].strip().split()
    sample_phrase = " ".join(tail_words[:3])
    assert sample_phrase in raw_content_2
