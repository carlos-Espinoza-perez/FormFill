import pytest
from unittest.mock import patch, MagicMock
from app.models import AnswerRequest, Question
from app.services.answering import answer_form_questions
from app.services.retrieval import RetrievedChunk

@pytest.mark.asyncio
async def test_answer_form_questions_with_mocked_llm():
    # 40 preguntas para verificar partición en lotes (batch size 15 -> 3 lotes: 15, 15, 10)
    questions = [
        Question(
            id=f"q_{i}",
            type="short_text" if i % 2 == 0 else "multiple_choice",
            title=f"Pregunta {i}",
            options=["Opción A", "Opción B"] if i % 2 != 0 else None,
        )
        for i in range(40)
    ]

    request = AnswerRequest(
        folder_id="f_test_123",
        form_title="Formulario de Prueba 40 preguntas",
        questions=questions,
    )

    mock_chunks = {
        f"q_{i}": [
            RetrievedChunk(
                id=f"c_{i}",
                document_id="doc_1",
                filename="Manual.pdf",
                source_label=f"Página {i+1}",
                content=f"Contenido relevante para la pregunta {i}",
                similarity=0.85,
            )
        ]
        for i in range(40)
    }

    # Mock de Supabase profile
    mock_supabase = MagicMock()
    mock_supabase.table().select().eq().execute.return_value.data = [
        {"key": "nombre", "value": "Estudiante Prueba"}
    ]

    # Mock de LLM generate_structured
    call_count = 0
    def mock_generate_structured(sys_prompt, user_prompt, schema):
        nonlocal call_count
        call_count += 1
        # Extraer IDs de preguntas presentes en el prompt
        ans_list = []
        for i in range(40):
            if f"PREGUNTA ID: q_{i}" in user_prompt:
                if i % 2 == 0:
                    ans_list.append({
                        "question_id": f"q_{i}",
                        "value": f"Respuesta a pregunta {i}",
                        "confidence": 0.9,
                    })
                else:
                    ans_list.append({
                        "question_id": f"q_{i}",
                        "value": "Opción A",
                        "confidence": 0.85,
                    })
        return {"answers": ans_list}

    with patch("app.services.answering.get_supabase", return_value=mock_supabase), \
         patch("app.services.answering.retrieve_contexts_for_questions", return_value=mock_chunks), \
         patch("app.llm.generate_structured", side_effect=mock_generate_structured):

        response = await answer_form_questions(request, user_id="user_owner_1")

        # Debe haber procesado en 3 lotes (40 / 15 = ceil -> 3)
        assert call_count == 3
        assert len(response.answers) == 40

        # Verificar fuentes provienen de los chunks enviados
        for i, ans in enumerate(response.answers):
            assert ans.question_id == f"q_{i}"
            assert len(ans.sources) == 1
            assert ans.sources[0].document == "Manual.pdf"
            assert ans.sources[0].label == f"Página {i+1}"

@pytest.mark.asyncio
async def test_answer_unbacked_returns_null_with_note():
    question = Question(
        id="q_unknown",
        type="short_text",
        title="Pregunta sin contexto",
    )
    request = AnswerRequest(
        folder_id="f_test",
        form_title="Formulario",
        questions=[question],
    )

    mock_supabase = MagicMock()
    mock_supabase.table().select().eq().execute.return_value.data = []

    def mock_generate_structured(sys, usr, schema):
        return {
            "answers": [
                {
                    "question_id": "q_unknown",
                    "value": None,
                    "confidence": 0.0,
                    "note": "No se encontró información en los documentos.",
                }
            ]
        }

    with patch("app.services.answering.get_supabase", return_value=mock_supabase), \
         patch("app.services.answering.retrieve_contexts_for_questions", return_value={"q_unknown": []}), \
         patch("app.llm.generate_structured", side_effect=mock_generate_structured):

        response = await answer_form_questions(request, user_id="user_owner_1")
        assert len(response.answers) == 1
        ans = response.answers[0]
        assert ans.value is None
        assert ans.confidence == 0.0
        assert "No se encontró" in (ans.note or "")
