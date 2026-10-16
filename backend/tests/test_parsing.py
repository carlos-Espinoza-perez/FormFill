import io
import pytest
from pptx import Presentation
from pptx.util import Inches
from pypdf import PdfWriter
from app.services.parsing import parse_pptx, parse_pdf, parse_plain_text, parse_document

def create_sample_pptx() -> bytes:
    prs = Presentation()
    slide_layout = prs.slide_layouts[0] # Title slide
    slide1 = prs.slides.add_slide(slide_layout)
    slide1.shapes.title.text = "Presentación de Prueba"
    slide1.placeholders[1].text = "Contenido de la diapositiva 1"

    slide2 = prs.slides.add_slide(prs.slide_layouts[1])
    slide2.shapes.title.text = "Segunda Diapositiva"
    slide2.placeholders[1].text = "Información importante sobre el tema"

    bio = io.BytesIO()
    prs.save(bio)
    return bio.getvalue()

def create_sample_pdf(with_text: bool = True) -> bytes:
    writer = PdfWriter()
    page = writer.add_blank_page(width=200, height=200)
    # En pypdf un blank page no tiene stream de texto
    bio = io.BytesIO()
    writer.write(bio)
    return bio.getvalue()

def test_parse_pptx():
    pptx_bytes = create_sample_pptx()
    units = parse_pptx(pptx_bytes)

    assert len(units) == 2
    assert units[0].label == "Diapositiva 1"
    assert "Presentación de Prueba" in units[0].text
    assert units[1].label == "Diapositiva 2"
    assert "Segunda Diapositiva" in units[1].text

def test_parse_pdf_empty_raises_error():
    empty_pdf_bytes = create_sample_pdf(with_text=False)
    with pytest.raises(ValueError) as exc_info:
        parse_pdf(empty_pdf_bytes)
    assert "El documento no tiene texto extraíble (posible PDF escaneado)" in str(exc_info.value)

def test_parse_plain_text():
    text_sample = "Línea 1\nLínea 2\nLínea 3"
    units = parse_plain_text(text_sample.encode("utf-8"))
    assert len(units) == 1
    assert units[0].label == "Bloque 1"
    assert "Línea 1" in units[0].text

def test_parse_document_router():
    pptx_bytes = create_sample_pptx()
    units = parse_document(pptx_bytes, "diapositivas_curso.pptx")
    assert len(units) == 2

    with pytest.raises(ValueError) as exc:
        parse_document(b"dummy", "archivo.exe")
    assert "Extensión no soportada" in str(exc.value)
