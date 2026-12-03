from app.services.voice import SentenceBuffer, SlideMarkerParser, clean_text_for_tts


def test_clean_text_for_tts_strips_markdown():
    raw = "## Título\nEsto es **muy** *importante* y usa `codigo`."
    assert clean_text_for_tts(raw) == "Título Esto es muy importante y usa codigo."


def test_sentence_buffer_splits_complete_sentences():
    sb = SentenceBuffer(min_chars=20)
    out1 = sb.feed("Hola estudiante, bienvenido ")
    assert out1 == ["Hola estudiante,"]
    out2 = sb.feed("a la clase de hoy. ¿Qué tema ")
    assert out2 == ["bienvenido a la clase de hoy."]
    out3 = sb.feed("quieres repasar?")
    assert out3 == []
    assert sb.flush() == "¿Qué tema quieres repasar?"


def test_slide_marker_parser_handles_split_tokens():
    parser = SlideMarkerParser()
    events = []
    for tok in ["[[SLI", "DE:2]]", "Ahora vemos ", "la segunda hoja. [[SLIDE:3]] Y aquí la tercera."]:
        events.extend(parser.feed(tok))
    events.extend(parser.flush())

    assert events == [
        ("slide", 2),
        ("text", "Ahora vemos "),
        ("text", "la segunda hoja. "),
        ("slide", 3),
        ("text", " Y aquí la tercera."),
    ]
