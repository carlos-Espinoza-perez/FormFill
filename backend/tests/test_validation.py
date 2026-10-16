from app.models import Question, ScaleConfig, GridConfig, SourceRef
from app.services.validation import validate_answer, find_best_matching_option

def test_matching_option_exact_and_fuzzy():
    options = ["Ingeniería Civil", "Ingeniería en Software", "Medicina"]

    # Coincidencia exacta con diferencias de mayúsculas/tildes
    assert find_best_matching_option("ingenieria en software", options) == "Ingeniería en Software"

    # Coincidencia difusa (typo leve)
    assert find_best_matching_option("Ingenieria en Softwar", options) == "Ingeniería en Software"

    # Sin coincidencia
    assert find_best_matching_option("Arquitectura", options) is None

def test_validate_multiple_choice_valid_and_invalid():
    q = Question(
        id="q_choice",
        type="multiple_choice",
        title="Carrera",
        options=["Sistemas", "Industrial", "Mecatrónica"],
    )
    sources = [SourceRef(document="CV.pdf", label="Página 1")]

    # Caso 1: Opción válida
    ans1 = validate_answer(q, {"value": "sistemas", "confidence": 0.9}, sources)
    assert ans1.value == "Sistemas"
    assert ans1.confidence == 0.9
    assert len(ans1.sources) == 1
    assert ans1.sources[0].document == "CV.pdf"

    # Caso 2: Opción que no existe -> debe devolver value=None y note
    ans2 = validate_answer(q, {"value": "Derecho", "confidence": 0.8}, sources)
    assert ans2.value is None
    assert ans2.confidence == 0.0
    assert "no coincide" in (ans2.note or "").lower()

def test_validate_checkboxes():
    q = Question(
        id="q_chk",
        type="checkboxes",
        title="Herramientas",
        options=["Git", "Docker", "Kubernetes"],
    )
    # Lista con una válida y una inválida
    ans = validate_answer(q, {"value": ["git", "Jenkins"], "confidence": 0.85}, [])
    assert ans.value == ["Git"]
    assert ans.confidence == 0.85

def test_validate_linear_scale():
    q = Question(
        id="q_scale",
        type="linear_scale",
        title="Calificación",
        scale=ScaleConfig(min=1, max=5),
    )

    # Válido
    ans_ok = validate_answer(q, {"value": "4", "confidence": 0.95}, [])
    assert ans_ok.value == "4"

    # Fuera de rango
    ans_out = validate_answer(q, {"value": "10", "confidence": 0.95}, [])
    assert ans_out.value is None
    assert "fuera del rango" in (ans_out.note or "").lower()

def test_validate_date_and_time():
    q_date = Question(id="q_date", type="date", title="Nacimiento")
    q_time = Question(id="q_time", type="time", title="Turno")

    # Fecha válida e inválida
    assert validate_answer(q_date, {"value": "2026-10-15"}, []).value == "2026-10-15"
    assert validate_answer(q_date, {"value": "15/10/2026"}, []).value is None

    # Hora válida e inválida
    assert validate_answer(q_time, {"value": "14:30"}, []).value == "14:30"
    assert validate_answer(q_time, {"value": "2:30 PM"}, []).value is None

def test_validate_unsupported_file_upload():
    q_file = Question(id="q_file", type="file_upload", title="Subir constancia")
    ans = validate_answer(q_file, {"value": "archivo.pdf", "confidence": 1.0}, [])
    assert ans.value is None
    assert ans.confidence == 0.0
