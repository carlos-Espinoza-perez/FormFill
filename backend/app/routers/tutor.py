import asyncio
import base64
import json
import logging
import time
from typing import Any
from fastapi import APIRouter, Depends, HTTPException, Response, WebSocket, WebSocketDisconnect, status
from pydantic import BaseModel, Field
from app import llm
from app.auth import get_current_user_jwt, verify_jwt_token
from app.db import get_supabase
from app.routers.documents import download_storage_file, remove_storage_files, upload_storage_file
from app.services.voice import SentenceBuffer, SlideMarkerParser, synthesize_speech, transcribe_audio

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/tutor", tags=["Profesor IA"])

MODE_INSTRUCTIONS = {
    "libre": "Responde las dudas del estudiante de forma clara, cercana y conversacional.",
    "guiado": "Explica el contenido en orden secuencial, pasando de diapositiva en diapositiva (2 o 3 por turno) con pausas naturales para confirmar comprensión.",
    "resumen": "Da una síntesis concisa y directa de los puntos clave sin rodeos.",
    "evaluacion": "Haz una pregunta de evaluación a la vez para comprobar la comprensión del estudiante y espera su respuesta antes de dar la solución.",
    "profundizacion": "Amplía el concepto con ejemplos cotidianos, analogías claras y detalles técnicos útiles.",
}


def _load_document_slides(document_id: str, user_id: str) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    """
    Obtiene los metadatos del documento y sus diapositivas/páginas ordenadas
    agrupando los chunks por source_label según su `position` original.
    """
    supabase = get_supabase()
    doc_res = (
        supabase.table("documents")
        .select("id, filename, mime_type, storage_path, status")
        .eq("id", document_id)
        .eq("user_id", user_id)
        .execute()
    )
    if not doc_res.data:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error": {"code": "NOT_FOUND", "message": "Documento no encontrado."}},
        )
    doc = doc_res.data[0]

    chunks_res = (
        supabase.table("chunks")
        .select("position, source_label, content")
        .eq("document_id", document_id)
        .eq("user_id", user_id)
        .order("position")
        .execute()
    )

    slides_by_label: dict[str, list[str]] = {}
    ordered_labels: list[str] = []
    for row in (chunks_res.data or []):
        label = row.get("source_label") or "Sección"
        content = (row.get("content") or "").strip()
        if label not in slides_by_label:
            slides_by_label[label] = []
            ordered_labels.append(label)
        if content:
            slides_by_label[label].append(content)

    slides: list[dict[str, Any]] = []
    for idx, label in enumerate(ordered_labels, start=1):
        slides.append({
            "slideNumber": idx,
            "label": label,
            "content": "\n\n".join(slides_by_label[label]),
        })

    return doc, slides


@router.get("/documents/{document_id}/slides")
async def get_document_slides(
    document_id: str,
    user_id: str = Depends(get_current_user_jwt),
):
    doc, slides = await asyncio.to_thread(_load_document_slides, document_id, user_id)
    filename = doc.get("filename", "")
    is_pdf = filename.lower().endswith(".pdf") or doc.get("mime_type") == "application/pdf"
    return {
        "documentId": doc["id"],
        "filename": filename,
        "mimeType": doc.get("mime_type", ""),
        "isPdf": is_pdf,
        "totalSlides": len(slides),
        "slides": slides,
    }


@router.get("/documents/{document_id}/file")
async def get_document_file(
    document_id: str,
    user_id: str = Depends(get_current_user_jwt),
):
    supabase = get_supabase()
    doc_res = (
        supabase.table("documents")
        .select("id, filename, mime_type, storage_path")
        .eq("id", document_id)
        .eq("user_id", user_id)
        .execute()
    )
    if not doc_res.data:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error": {"code": "NOT_FOUND", "message": "Documento no encontrado."}},
        )
    doc = doc_res.data[0]
    file_bytes = await asyncio.to_thread(download_storage_file, doc["storage_path"])
    mime = doc.get("mime_type") or "application/octet-stream"
    return Response(content=file_bytes, media_type=mime)


class SlideAudioRequest(BaseModel):
    slideNumber: int = Field(ge=1)
    voice: str | None = None
    rate: str = "+10%"
    previousSummary: str = ""
    sourceDocumentIds: list[str] = Field(default_factory=list)
    folderId: str | None = None


@router.post("/documents/{document_id}/slide-audio")
async def generate_slide_audio(
    document_id: str,
    body: SlideAudioRequest,
    user_id: str = Depends(get_current_user_jwt),
):
    """
    Genera una explicación interactiva (no solo lectura literal, sino interpretación
    usando los términos escritos de la diapositiva) y su audio MP3 para estudio offline.
    """
    doc, slides = await asyncio.to_thread(_load_document_slides, document_id, user_id)
    if not slides:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"error": {"code": "NO_SLIDES", "message": "El documento no tiene contenido procesado."}},
        )

    idx = body.slideNumber - 1
    if idx < 0 or idx >= len(slides):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error": {"code": "SLIDE_NOT_FOUND", "message": "Número de hoja fuera de rango."}},
        )

    current = slides[idx]
    next_hint = (
        f"Siguiente hoja ({slides[idx + 1]['slideNumber']} - {slides[idx + 1]['label']}): "
        f"{slides[idx + 1]['content'][:140]}"
        if idx + 1 < len(slides)
        else "Esta es la última hoja de la presentación."
    )

    # Enriquecimiento multi-fuente: buscar contexto relevante en otros documentos seleccionados de la carpeta
    extra_sources_text = ""
    extra_ids = [sid for sid in body.sourceDocumentIds if sid and sid != document_id]
    if extra_ids and body.folderId:
        try:
            def _fetch_multi_source() -> str:
                supabase = get_supabase()
                query_str = f"{doc['filename']} {current['label']} {current['content'][:500]}"
                emb = llm.embed_texts([query_str])[0]
                rpc_res = supabase.rpc(
                    "match_chunks",
                    {
                        "query_embedding": emb,
                        "p_folder_id": body.folderId,
                        "p_user_id": user_id,
                        "match_count": 12,
                    },
                ).execute()
                extra_blocks: list[str] = []
                allowed = set(extra_ids)
                for item in (rpc_res.data or []):
                    if item.get("document_id") in allowed and float(item.get("similarity", 0.0)) >= 0.22:
                        fname = item.get("filename", "Fuente adicional")
                        lbl = item.get("source_label", "")
                        extra_blocks.append(f"[{fname} — {lbl}]\n{item['content']}")
                        if len(extra_blocks) >= 4:
                            break
                return "\n\n---\n\n".join(extra_blocks)

            extra_sources_text = await asyncio.to_thread(_fetch_multi_source)
        except Exception as e:
            logger.debug("Error consultando fuentes adicionales para slide-audio: %s", e)

    system_prompt = (
        "Eres un profesor universitario cercano, claro y dinámico grabando una clase en audio en español.\n"
        "Reglas estrictas para el guion de esta hoja:\n"
        "- NO te limites a leer textualmente las viñetas: interpreta el contenido, explica el porqué, "
        "da una analogía o ejemplo breve y haz que suene como una clase real e interactiva.\n"
        "- SÍ debes usar e integrar los términos técnicos, conceptos clave, cifras o frases escritas en la presentación "
        "para que el estudiante reconozca exactamente lo que ve en la diapositiva.\n"
        "- Si hay material complementario de otras fuentes (prácticas, guías o libros), intégralo naturalmente para "
        "enriquecer la explicación y conectar la teoría con ejemplos prácticos.\n"
        "- Conecta brevemente con la hoja anterior si aplica, y cierra con una transición natural "
        "(o conclusión si es la última hoja).\n"
        "- No uses markdown, asteriscos, viñetas ni corchetes. Solo texto hablado natural."
    )

    extra_section = (
        f"\n\nMaterial complementario de otras fuentes seleccionadas:\n{extra_sources_text}"
        if extra_sources_text
        else ""
    )

    user_prompt = (
        f"Presentación principal: {doc['filename']} (Hoja {current['slideNumber']} de {len(slides)} — {current['label']})\n"
        f"Resumen de lo recién explicado en hojas anteriores: {body.previousSummary or 'Inicio de la clase.'}\n\n"
        f"Contenido escrito de esta hoja:\n{current['content']}\n\n"
        f"Referencia de continuidad: {next_hint}"
        f"{extra_section}"
    )

    script = await asyncio.to_thread(llm.generate_chat_reply, system_prompt, user_prompt, None)
    mp3_bytes, tts_ms = await synthesize_speech(script, voice=body.voice, rate=body.rate)

    return {
        "slideNumber": current["slideNumber"],
        "label": current["label"],
        "slideContent": current["content"],
        "script": script,
        "audioBase64": base64.b64encode(mp3_bytes).decode("ascii"),
        "mimeType": "audio/mpeg",
        "ttsLatencyMs": tts_ms,
    }


class SyllabusBlockRequest(BaseModel):
    documentId: str
    fromSlide: int = Field(ge=1)
    toSlide: int = Field(ge=1)
    syllabusFocus: str = ""
    voice: str | None = None
    rate: str = "+10%"
    previousSummary: str = ""
    isFirstBlock: bool = False
    isLastBlock: bool = False


@router.post("/syllabus-audio-block")
async def generate_syllabus_block_audio(
    body: SyllabusBlockRequest,
    user_id: str = Depends(get_current_user_jwt),
):
    """
    Genera un bloque de audio continuo para una clase unificada de múltiples documentos
    (temario completo de examen), resumiendo e interpretando un rango de hojas.
    """
    doc, slides = await asyncio.to_thread(_load_document_slides, body.documentId, user_id)
    if not slides:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"error": {"code": "NO_SLIDES", "message": "El documento no tiene contenido procesado."}},
        )

    start_idx = max(0, body.fromSlide - 1)
    end_idx = min(len(slides), body.toSlide)
    selected = slides[start_idx:end_idx]
    if not selected:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"error": {"code": "EMPTY_RANGE", "message": "Rango de hojas vacío."}},
        )

    block_text = "\n\n".join(
        f"[{s['label']}]\n{s['content'][:900]}" for s in selected
    )
    if len(block_text) > 9000:
        block_text = block_text[:9000]

    opening_rule = (
        "- Es el INICIO de la clase completa: saluda brevemente y presenta el propósito de repasar todo el temario."
        if body.isFirstBlock
        else "- NO saludes de nuevo ni reinicies la clase: continúa de forma fluida desde el bloque anterior."
    )
    closing_rule = (
        "- Es el CIERRE de toda la clase: haz una conclusión integradora final y desea éxito en el examen."
        if body.isLastBlock
        else "- Termina con una transición suave hacia el siguiente bloque o tema."
    )
    focus_section = (
        f"\n\nTemario y enfoque indicado por el estudiante:\n{body.syllabusFocus.strip()}"
        if body.syllabusFocus.strip()
        else ""
    )

    system_prompt = (
        "Eres un profesor universitario experto grabando una única clase magistral continua de repaso para examen en español.\n"
        "Reglas estrictas:\n"
        "- Interpreta y explica los conceptos clave, procedimientos y relaciones causa-efecto con claridad; "
        "NO leas listas de forma robótica.\n"
        "- Integra los términos técnicos exactos escritos en las diapositivas o prácticas.\n"
        "- Si el bloque corresponde a un laboratorio o práctica, enfócate en el dominio conceptual, propósito de cada equipo/protocolo y flujo del procedimiento.\n"
        f"{opening_rule}\n"
        f"{closing_rule}\n"
        "- Extensión ideal: explicación sólida y clara de unas 220 a 340 palabras (texto hablado natural, sin markdown, viñetas ni corchetes)."
    )

    user_prompt = (
        f"Documento actual: {doc['filename']} (Hojas {selected[0]['slideNumber']}–{selected[-1]['slideNumber']} de {len(slides)})\n"
        f"Resumen de lo recién explicado en el bloque anterior: {body.previousSummary or 'Inicio de la sesión.'}\n"
        f"{focus_section}\n\n"
        f"Contenido de este bloque:\n{block_text}"
    )

    script = await asyncio.to_thread(llm.generate_chat_reply, system_prompt, user_prompt, None)
    mp3_bytes, tts_ms = await synthesize_speech(script, voice=body.voice, rate=body.rate)

    return {
        "documentId": doc["id"],
        "filename": doc["filename"],
        "fromSlide": selected[0]["slideNumber"],
        "toSlide": selected[-1]["slideNumber"],
        "label": f"{doc['filename']} (Hojas {selected[0]['slideNumber']}–{selected[-1]['slideNumber']})",
        "slideContent": block_text,
        "script": script,
        "audioBase64": base64.b64encode(mp3_bytes).decode("ascii"),
        "mimeType": "audio/mpeg",
        "ttsLatencyMs": tts_ms,
    }


class CloudLessonSlide(BaseModel):
    slideNumber: int
    label: str
    slideContent: str
    script: str
    audioBase64: str


class CloudLessonCreate(BaseModel):
    id: str
    documentId: str
    filename: str
    isPdf: bool = False
    voice: str
    createdAt: str
    fromSlide: int
    toSlide: int
    slides: list[CloudLessonSlide]


def _lesson_index_path(user_id: str) -> str:
    return f"{user_id}/offline_lessons/index.json"


def _lesson_file_path(user_id: str, lesson_id: str) -> str:
    safe_id = "".join(c for c in lesson_id if c.isalnum() or c in "-_")
    return f"{user_id}/offline_lessons/{safe_id}.json"


def _read_lesson_index(user_id: str) -> list[dict[str, Any]]:
    try:
        raw = download_storage_file(_lesson_index_path(user_id))
        data = json.loads(raw.decode("utf-8"))
        return data if isinstance(data, list) else []
    except Exception:
        return []


def _write_lesson_index(user_id: str, items: list[dict[str, Any]]) -> None:
    payload = json.dumps(items, ensure_ascii=False).encode("utf-8")
    upload_storage_file(_lesson_index_path(user_id), payload, "application/json")


@router.get("/lessons")
async def list_cloud_lessons(user_id: str = Depends(get_current_user_jwt)):
    items = await asyncio.to_thread(_read_lesson_index, user_id)
    items.sort(key=lambda x: x.get("createdAt", ""), reverse=True)
    return items


@router.post("/lessons")
async def save_cloud_lesson(
    body: CloudLessonCreate,
    user_id: str = Depends(get_current_user_jwt),
):
    def _save() -> dict[str, Any]:
        lesson_dict = body.model_dump()
        upload_storage_file(
            _lesson_file_path(user_id, body.id),
            json.dumps(lesson_dict, ensure_ascii=False).encode("utf-8"),
            "application/json",
        )
        summary = {
            "id": body.id,
            "documentId": body.documentId,
            "filename": body.filename,
            "isPdf": body.isPdf,
            "voice": body.voice,
            "createdAt": body.createdAt,
            "fromSlide": body.fromSlide,
            "toSlide": body.toSlide,
            "slideCount": len(body.slides),
        }
        items = [it for it in _read_lesson_index(user_id) if it.get("id") != body.id]
        items.insert(0, summary)
        _write_lesson_index(user_id, items)
        return summary

    return await asyncio.to_thread(_save)


@router.get("/lessons/{lesson_id}")
async def get_cloud_lesson(
    lesson_id: str,
    user_id: str = Depends(get_current_user_jwt),
):
    try:
        raw = await asyncio.to_thread(download_storage_file, _lesson_file_path(user_id, lesson_id))
        return json.loads(raw.decode("utf-8"))
    except Exception:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error": {"code": "NOT_FOUND", "message": "Clase guardada no encontrada."}},
        )


@router.get("/lessons/{lesson_id}/mp3")
async def download_cloud_lesson_mp3(
    lesson_id: str,
    user_id: str = Depends(get_current_user_jwt),
):
    try:
        raw = await asyncio.to_thread(download_storage_file, _lesson_file_path(user_id, lesson_id))
        lesson = json.loads(raw.decode("utf-8"))
    except Exception:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error": {"code": "NOT_FOUND", "message": "Clase guardada no encontrada."}},
        )

    mp3_parts = [base64.b64decode(s["audioBase64"]) for s in lesson.get("slides", []) if s.get("audioBase64")]
    combined = b"".join(mp3_parts)
    safe_name = (lesson.get("filename") or "clase").replace('"', "").replace("/", "_")
    return Response(
        content=combined,
        media_type="audio/mpeg",
        headers={"Content-Disposition": f'attachment; filename="{safe_name}.mp3"'},
    )


@router.delete("/lessons/{lesson_id}")
async def delete_cloud_lesson(
    lesson_id: str,
    user_id: str = Depends(get_current_user_jwt),
):
    def _delete() -> None:
        remove_storage_files([_lesson_file_path(user_id, lesson_id)])
        items = [it for it in _read_lesson_index(user_id) if it.get("id") != lesson_id]
        _write_lesson_index(user_id, items)

    await asyncio.to_thread(_delete)
    return {"status": "deleted", "id": lesson_id}


def _retrieve_tutor_context(
    query_text: str,
    user_id: str,
    folder_id: str | None,
    document_id: str | None = None,
    slide_number: int | None = None,
) -> tuple[str, list[dict[str, Any]]]:
    """
    Construye el contexto completo para el Profesor IA:
    1. Si hay documento activo: mapa completo de diapositivas + contenido íntegro de la hoja actual y la siguiente.
    2. Búsqueda semántica RAG (match_chunks) en la carpeta.
    """
    citations: list[dict[str, Any]] = []
    context_blocks: list[str] = []

    if document_id:
        try:
            doc, slides = _load_document_slides(document_id, user_id)
            if slides:
                # Mapa compacto: en presentaciones largas (>20 hojas) solo número y título/etiqueta para ahorrar tokens
                compact_limit = 45 if len(slides) > 20 else 90
                index_lines = []
                for s in slides:
                    snippet = s["content"].replace("\n", " ")[:compact_limit].strip()
                    index_lines.append(f"{s['slideNumber']}. {s['label']}: {snippet}")
                context_blocks.append(
                    f"[Mapa de '{doc['filename']}' ({len(slides)} hojas)]\n"
                    + "\n".join(index_lines)
                )

                current_idx = slide_number if slide_number and 1 <= slide_number <= len(slides) else 1
                end_idx = min(len(slides), current_idx + 1)
                for n in range(current_idx, end_idx + 1):
                    s = slides[n - 1]
                    tag = "HOJA ACTUAL" if n == current_idx else f"HOJA SIGUIENTE ({n})"
                    context_blocks.append(f"[{tag} - #{s['slideNumber']} ({s['label']})]\n{s['content']}")
                    citations.append({"filename": doc["filename"], "source_label": s["label"], "document_id": document_id})
        except Exception as e:
            logger.debug("Error cargando mapa de documento: %s", e)

    if folder_id:
        try:
            supabase = get_supabase()
            emb = llm.embed_texts([query_text])[0]
            rpc_res = supabase.rpc(
                "match_chunks",
                {
                    "query_embedding": emb,
                    "p_folder_id": folder_id,
                    "p_user_id": user_id,
                    "match_count": 4,
                },
            ).execute()

            for item in (rpc_res.data or []):
                sim = float(item.get("similarity", 0.0))
                if sim >= 0.22:
                    filename = item.get("filename", "Documento")
                    label = item.get("source_label", "")
                    context_blocks.append(f"[RAG: {filename} - {label}]\n{item['content']}")
                    citations.append({
                        "filename": filename,
                        "source_label": label,
                        "document_id": item.get("document_id"),
                        "similarity": round(sim, 3),
                    })
        except Exception as e:
            logger.debug("Error en match_chunks para tutor: %s", e)

    return "\n\n---\n\n".join(context_blocks), citations


def _build_tutor_system_prompt(mode: str, slide_number: int | None, context_text: str) -> str:
    mode_desc = MODE_INSTRUCTIONS.get(mode, MODE_INSTRUCTIONS["libre"])
    slide_hint = (
        f"El estudiante está viendo actualmente la hoja/diapositiva {slide_number}."
        if slide_number
        else "El estudiante está viendo la hoja/diapositiva 1."
    )
    context_section = (
        f"\n\nMaterial de estudio del estudiante:\n{context_text}"
        if context_text
        else "\n\nNo hay un documento específico cargado en este momento; responde con tu conocimiento académico."
    )

    return (
        "Eres un profesor virtual cercano, claro y paciente que conversa por voz en español.\n"
        "Reglas para que tu respuesta suene natural al leerse en voz alta:\n"
        "- Habla con naturalidad, como en una tutoría real entre dos personas.\n"
        "- Evita listas largas con viñetas, tablas markdown o símbolos innecesarios.\n"
        "- Usa frases claras y de longitud moderada.\n"
        "- CONTROL DEL VISOR DE DIAPOSITIVAS: Cuando comiences a explicar una hoja/diapositiva o avances a la siguiente, "
        "escribe exactamente la etiqueta [[SLIDE:N]] (por ejemplo [[SLIDE:1]] o [[SLIDE:2]]) justo antes de empezar a hablar de esa hoja. "
        "El sistema cambiará la pantalla automáticamente al escuchar esa etiqueta. Nunca menciones ni leas los corchetes.\n"
        "- Si el estudiante dice 'comienza a explicarme la clase' o 'sigue explicando', avanza de forma ordenada "
        "explicando 2 o 3 hojas por turno (usando [[SLIDE:N]] en cada cambio) y haz una pausa natural preguntando si quiere continuar o tiene dudas.\n"
        f"- Modo de estudio actual ({mode}): {mode_desc}\n"
        f"- {slide_hint}"
        f"{context_section}"
    ).strip()


@router.websocket("/ws")
async def tutor_voice_ws(websocket: WebSocket):
    token = websocket.query_params.get("token", "")
    try:
        user_id = verify_jwt_token(token)
    except HTTPException:
        await websocket.close(code=4001, reason="Unauthorized")
        return

    await websocket.accept()

    history: list[dict[str, str]] = []
    active_turn_id: str | None = None
    active_task: asyncio.Task | None = None

    async def cancel_active_turn(notify: bool = True) -> None:
        nonlocal active_turn_id, active_task
        prev_turn = active_turn_id
        active_turn_id = None
        if active_task and not active_task.done():
            active_task.cancel()
            try:
                await active_task
            except asyncio.CancelledError:
                pass
            except Exception:
                pass
        active_task = None
        if notify and prev_turn:
            try:
                await websocket.send_json({"type": "cancelled", "turnId": prev_turn})
            except Exception:
                pass

    async def process_turn(payload: dict[str, Any]) -> None:
        nonlocal active_turn_id
        turn_id: str = str(payload.get("turnId") or f"turn-{int(time.time() * 1000)}")
        active_turn_id = turn_id
        t_start = time.perf_counter()

        try:
            msg_type = payload.get("type")
            folder_id = payload.get("folderId") or None
            document_id = payload.get("documentId") or None
            slide_number = payload.get("slideNumber")
            mode = str(payload.get("mode") or "libre")
            voice = payload.get("voice") or None

            stt_ms = 0.0
            if msg_type == "audio":
                audio_b64 = payload.get("audioBase64", "")
                if not audio_b64:
                    await websocket.send_json({"type": "done", "turnId": turn_id})
                    return
                audio_bytes = base64.b64decode(audio_b64)
                mime_type = str(payload.get("mimeType") or "audio/wav")
                ext = "webm" if "webm" in mime_type else "wav"
                user_text, stt_ms = await transcribe_audio(audio_bytes, filename=f"speech.{ext}", language="es")

                if turn_id != active_turn_id:
                    return
                await websocket.send_json({
                    "type": "transcript",
                    "turnId": turn_id,
                    "text": user_text,
                    "sttLatencyMs": stt_ms,
                })
            else:
                user_text = str(payload.get("text") or "").strip()

            if not user_text:
                await websocket.send_json({"type": "done", "turnId": turn_id})
                return

            context_text, citations = await asyncio.to_thread(
                _retrieve_tutor_context,
                user_text,
                user_id,
                folder_id,
                document_id,
                slide_number,
            )
            if turn_id != active_turn_id:
                return

            if citations:
                await websocket.send_json({
                    "type": "citations",
                    "turnId": turn_id,
                    "citations": citations,
                })

            system_prompt = _build_tutor_system_prompt(mode, slide_number, context_text)
            marker_parser = SlideMarkerParser()
            sentence_buf = SentenceBuffer()
            full_reply_parts: list[str] = []
            first_token_ms: float | None = None
            first_audio_ms: float | None = None
            pending_slide: int | None = None
            tts_queue: asyncio.Queue[tuple[str, int | None] | None] = asyncio.Queue()

            async def tts_worker() -> None:
                nonlocal first_audio_ms
                while True:
                    item = await tts_queue.get()
                    if item is None:
                        break
                    sentence, slide_for_chunk = item
                    if turn_id != active_turn_id or not sentence.strip():
                        continue
                    mp3_bytes, tts_ms = await synthesize_speech(sentence, voice=voice)
                    if turn_id != active_turn_id or not mp3_bytes:
                        continue
                    if first_audio_ms is None:
                        first_audio_ms = round((time.perf_counter() - t_start) * 1000.0, 1)
                    await websocket.send_json({
                        "type": "audio_chunk",
                        "turnId": turn_id,
                        "audioBase64": base64.b64encode(mp3_bytes).decode("ascii"),
                        "mimeType": "audio/mpeg",
                        "text": sentence,
                        "slideNumber": slide_for_chunk,
                        "ttsLatencyMs": tts_ms,
                    })

            worker_task = asyncio.create_task(tts_worker())

            async def enqueue_sentence(sentence: str) -> None:
                nonlocal pending_slide
                if turn_id != active_turn_id or not sentence.strip():
                    return
                slide_for_chunk = pending_slide
                pending_slide = None
                await tts_queue.put((sentence, slide_for_chunk))

            async def handle_parsed_events(events: list[tuple[str, str | int]]) -> None:
                nonlocal pending_slide
                for kind, value in events:
                    if turn_id != active_turn_id:
                        return
                    if kind == "slide":
                        prev_rem = sentence_buf.flush()
                        if prev_rem:
                            await enqueue_sentence(prev_rem)
                        pending_slide = int(value)
                    elif kind == "text" and isinstance(value, str):
                        full_reply_parts.append(value)
                        for sentence in sentence_buf.feed(value):
                            await enqueue_sentence(sentence)

            usage_out: dict[str, int] = {}
            try:
                async for delta in llm.stream_chat_reply(system_prompt, user_text, history=history, usage_out=usage_out):
                    if turn_id != active_turn_id:
                        return
                    if first_token_ms is None:
                        first_token_ms = round((time.perf_counter() - t_start) * 1000.0, 1)
                    await handle_parsed_events(marker_parser.feed(delta))

                await handle_parsed_events(marker_parser.flush())

                rem = sentence_buf.flush()
                if rem and turn_id == active_turn_id:
                    await enqueue_sentence(rem)

                await tts_queue.put(None)
                await worker_task
            except asyncio.CancelledError:
                worker_task.cancel()
                raise
            finally:
                if not worker_task.done():
                    worker_task.cancel()

            if turn_id != active_turn_id:
                return

            full_reply = "".join(full_reply_parts).strip()
            if full_reply:
                history.append({"role": "user", "content": user_text})
                history.append({"role": "assistant", "content": full_reply})
                if len(history) > 20:
                    del history[:-20]

            await websocket.send_json({
                "type": "done",
                "turnId": turn_id,
                "metrics": {
                    "sttMs": stt_ms,
                    "firstTokenMs": first_token_ms,
                    "firstAudioMs": first_audio_ms,
                    "totalMs": round((time.perf_counter() - t_start) * 1000.0, 1),
                    "inputTokens": usage_out.get("inputTokens", 0),
                    "outputTokens": usage_out.get("outputTokens", 0),
                    "totalTokens": usage_out.get("totalTokens", 0),
                },
            })

        except asyncio.CancelledError:
            raise
        except Exception as e:
            logger.exception("Error en turno de voz %s", turn_id)
            if turn_id == active_turn_id:
                try:
                    await websocket.send_json({
                        "type": "error",
                        "turnId": turn_id,
                        "message": str(e),
                    })
                except Exception:
                    pass

    try:
        while True:
            raw_msg = await websocket.receive_text()
            data = json.loads(raw_msg)
            msg_type = data.get("type")

            if msg_type == "cancel":
                await cancel_active_turn(notify=True)
            elif msg_type == "reset":
                await cancel_active_turn(notify=False)
                history.clear()
                await websocket.send_json({"type": "reset_ok"})
            elif msg_type in ("audio", "text"):
                await cancel_active_turn(notify=False)
                active_task = asyncio.create_task(process_turn(data))
    except WebSocketDisconnect:
        await cancel_active_turn(notify=False)
    except Exception:
        await cancel_active_turn(notify=False)
