import logging
from app.db import get_supabase
from app.services.parsing import parse_document
from app.services.chunking import chunk_units
from app import llm

logger = logging.getLogger(__name__)

async def process_document_task(
    document_id: str,
    file_bytes: bytes,
    filename: str,
    user_id: str,
    folder_id: str,
) -> None:
    supabase = get_supabase()

    try:
        # 1. Marcar como processing
        supabase.table("documents").update({"status": "processing", "error_message": None}).eq("id", document_id).execute()

        # 2. Parseo
        units = parse_document(file_bytes, filename)

        # 3. Chunking
        chunks = chunk_units(units, filename)
        if not chunks:
            raise ValueError("No se generaron fragmentos de texto procesables a partir del archivo.")

        # 4. Generar embeddings
        texts_to_embed = [c.content for c in chunks]
        embeddings = llm.embed_texts(texts_to_embed)

        if len(embeddings) != len(chunks):
            raise RuntimeError("El número de embeddings generados no coincide con la cantidad de chunks.")

        # 5. Insertar chunks en lotes de 100
        batch_size = 100
        for i in range(0, len(chunks), batch_size):
            chunk_batch = chunks[i : i + batch_size]
            emb_batch = embeddings[i : i + batch_size]

            rows_to_insert = [
                {
                    "user_id": user_id,
                    "folder_id": folder_id,
                    "document_id": document_id,
                    "position": c.position,
                    "source_label": c.source_label,
                    "content": c.content,
                    "embedding": emb,
                }
                for c, emb in zip(chunk_batch, emb_batch)
            ]

            supabase.table("chunks").insert(rows_to_insert).execute()

        # 6. Marcar como ready
        supabase.table("documents").update({
            "status": "ready",
            "unit_count": len(units),
            "error_message": None,
        }).eq("id", document_id).execute()

    except Exception as e:
        logger.exception("Error durante la ingesta del documento %s (%s)", document_id, filename)
        error_msg = str(e)
        if "texto extraíble" in error_msg.lower():
            clean_msg = "El documento no tiene texto extraíble (posible PDF escaneado)."
        else:
            clean_msg = f"Error al procesar el archivo: {error_msg[:200]}"

        supabase.table("documents").update({
            "status": "error",
            "error_message": clean_msg,
        }).eq("id", document_id).execute()
