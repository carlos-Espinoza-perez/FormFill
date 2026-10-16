from fastapi import APIRouter, Depends, HTTPException, status
from app.auth import get_current_user_jwt
from app.db import get_supabase
from app.models import FolderCreate, FolderUpdate, FolderResponse, ChatRequest, ChatResponse, SourceRef
from app import llm

router = APIRouter(prefix="/folders", tags=["Folders"])

@router.get("", response_model=list[FolderResponse])
async def list_folders(user_id: str = Depends(get_current_user_jwt)):
    supabase = get_supabase()
    res = (
        supabase.table("folders")
        .select("id, name, created_at")
        .eq("user_id", user_id)
        .order("created_at", desc=False)
        .execute()
    )
    return res.data or []

@router.post("", response_model=FolderResponse, status_code=status.HTTP_201_CREATED)
async def create_folder(folder_in: FolderCreate, user_id: str = Depends(get_current_user_jwt)):
    supabase = get_supabase()
    try:
        res = (
            supabase.table("folders")
            .insert({"name": folder_in.name.strip(), "user_id": user_id})
            .execute()
        )
        if not res.data:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail={"error": {"code": "DB_ERROR", "message": "No se pudo crear la carpeta."}},
            )
        return res.data[0]
    except Exception as e:
        if "duplicate" in str(e).lower() or "unique" in str(e).lower():
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail={"error": {"code": "ALREADY_EXISTS", "message": "Ya existe una carpeta con ese nombre."}},
            )
        raise

@router.patch("/{folder_id}", response_model=FolderResponse)
async def update_folder(
    folder_id: str,
    folder_in: FolderUpdate,
    user_id: str = Depends(get_current_user_jwt),
):
    supabase = get_supabase()
    res = (
        supabase.table("folders")
        .update({"name": folder_in.name.strip()})
        .eq("id", folder_id)
        .eq("user_id", user_id)
        .execute()
    )
    if not res.data:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error": {"code": "NOT_FOUND", "message": "Carpeta no encontrada."}},
        )
    return res.data[0]

@router.delete("/{folder_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_folder(folder_id: str, user_id: str = Depends(get_current_user_jwt)):
    supabase = get_supabase()

    # 1. Obtener documentos de la carpeta para eliminar archivos de Storage
    docs_res = (
        supabase.table("documents")
        .select("id, storage_path")
        .eq("folder_id", folder_id)
        .eq("user_id", user_id)
        .execute()
    )
    storage_paths = [doc["storage_path"] for doc in (docs_res.data or []) if doc.get("storage_path")]

    # 2. Borrar archivos del bucket si existen
    if storage_paths:
        try:
            supabase.storage.from_("documents").remove(storage_paths)
        except Exception:
            # Continuar para asegurar el borrado en cascada en la BD
            pass

    # 3. Borrar la carpeta (las foreign keys con ON DELETE CASCADE borran documents y chunks)
    res = supabase.table("folders").delete().eq("id", folder_id).eq("user_id", user_id).execute()
    if not res.data:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error": {"code": "NOT_FOUND", "message": "Carpeta no encontrada."}},
        )
    return None

@router.post("/{folder_id}/chat", response_model=ChatResponse)
async def chat_with_folder_documents(
    folder_id: str,
    payload: ChatRequest,
    user_id: str = Depends(get_current_user_jwt),
):
    supabase = get_supabase()

    # 1. Verificar existencia y pertenencia de la carpeta
    f_res = supabase.table("folders").select("id, name").eq("id", folder_id).eq("user_id", user_id).execute()
    if not f_res.data:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error": {"code": "NOT_FOUND", "message": "Carpeta no encontrada."}},
        )
    folder_name = f_res.data[0]["name"]

    # 2. Embeber la consulta del usuario
    query_embs = llm.embed_texts([payload.message])
    if not query_embs:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail={"error": {"code": "EMBEDDING_ERROR", "message": "Error al procesar la consulta."}},
        )
    query_emb = query_embs[0]

    # 3. Recuperar los fragmentos más relevantes de la carpeta
    try:
        rpc_res = supabase.rpc(
            "match_chunks",
            {
                "query_embedding": query_emb,
                "p_folder_id": folder_id,
                "p_user_id": user_id,
                "match_count": 6,
            },
        ).execute()
        raw_chunks = rpc_res.data or []
    except Exception:
        raw_chunks = []

    relevant_chunks = [c for c in raw_chunks if float(c.get("similarity", 0.0)) >= 0.18]

    # 4. Construir fuentes y prompt
    sources: list[SourceRef] = []
    seen_sources = set()
    context_lines = []

    for c in relevant_chunks:
        doc_filename = c["filename"]
        doc_label = c["source_label"]
        source_key = f"{doc_filename}::{doc_label}"
        if source_key not in seen_sources:
            seen_sources.add(source_key)
            sources.append(SourceRef(document=doc_filename, label=doc_label))

        context_lines.append(f"[{doc_filename} - {doc_label}]:\n{c['content']}\n")

    context_str = "\n".join(context_lines) if context_lines else "(No se encontraron fragmentos relevantes en los documentos de esta carpeta)"

    system_prompt = f"""Eres el Asistente Experto de FormFill AI para la carpeta "{folder_name}". Tu propósito es responder de forma clara, didáctica y exhaustiva a las consultas del usuario basándote en los documentos cargados.

Reglas:
1. Responde en español con explicaciones rigurosas y bien estructuradas (puedes usar viñetas, listas y negritas).
2. Cita naturalmente de dónde obtienes la información cuando corresponda (por ejemplo: "[NombreDelArchivo, Diapositiva N]").
3. Si la respuesta no se encuentra en el contexto provisto, indícalo amablemente sin inventar datos.
4. Responde con tono profesional, útil y directo."""

    user_prompt = f"""### CONTEXTO DE DOCUMENTOS DE LA CARPETA "{folder_name}":
{context_str}

### PREGUNTA DEL USUARIO:
{payload.message}"""

    reply = llm.generate_chat_reply(
        system_prompt=system_prompt,
        user_prompt=user_prompt,
        history=[{"role": h.role, "content": h.content} for h in payload.history],
    )

    return ChatResponse(reply=reply, sources=sources)
