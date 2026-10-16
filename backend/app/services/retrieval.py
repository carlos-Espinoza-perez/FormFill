from dataclasses import dataclass
from app.db import get_supabase
from app.models import Question
from app import llm

# Umbral mínimo de similitud de coseno para descartar fragmentos irrelevantes
MIN_SIMILARITY_THRESHOLD = 0.20

@dataclass
class RetrievedChunk:
    id: str
    document_id: str
    filename: str
    source_label: str
    content: str
    similarity: float

def build_search_query(q: Question) -> str:
    parts = [q.title]
    if q.description:
        parts.append(q.description)
    if q.options:
        parts.append(" ".join(q.options))
    if q.grid:
        parts.append(" ".join(q.grid.rows))
        parts.append(" ".join(q.grid.columns))
    return " ".join(parts).strip()

def retrieve_contexts_for_questions(
    questions: list[Question],
    folder_id: str,
    user_id: str,
    match_count: int = 6,
) -> dict[str, list[RetrievedChunk]]:
    """
    Embebe las consultas de búsqueda de todas las preguntas en una sola llamada a OpenAI,
    y ejecuta match_chunks en Supabase pgvector filtrando por folder_id y user_id.
    """
    if not questions:
        return {}

    queries = [build_search_query(q) for q in questions]
    embeddings = llm.embed_texts(queries)
    supabase = get_supabase()

    results: dict[str, list[RetrievedChunk]] = {}

    for q, emb in zip(questions, embeddings):
        try:
            rpc_res = supabase.rpc(
                "match_chunks",
                {
                    "query_embedding": emb,
                    "p_folder_id": folder_id,
                    "p_user_id": user_id,
                    "match_count": match_count,
                },
            ).execute()

            chunks: list[RetrievedChunk] = []
            for item in (rpc_res.data or []):
                sim = float(item.get("similarity", 0.0))
                if sim >= MIN_SIMILARITY_THRESHOLD:
                    chunks.append(
                        RetrievedChunk(
                            id=item["id"],
                            document_id=item["document_id"],
                            filename=item["filename"],
                            source_label=item["source_label"],
                            content=item["content"],
                            similarity=sim,
                        )
                    )
            results[q.id] = chunks
        except Exception:
            results[q.id] = []

    return results
