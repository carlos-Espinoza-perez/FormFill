import os
import uuid
import time
import httpx
from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, BackgroundTasks, status
from app.auth import get_current_user_jwt
from app.config import load_settings
from app.db import get_supabase
from app.models import DocumentResponse
from app.services.ingestion import process_document_task

router = APIRouter(tags=["Documents"])

ALLOWED_EXTENSIONS = {".pdf", ".pptx", ".docx", ".txt", ".md"}

def upload_storage_file(storage_path: str, content: bytes, mime: str) -> None:
    settings = load_settings()
    url = f"{settings.SUPABASE_URL.rstrip('/')}/storage/v1/object/documents/{storage_path}"
    headers = {
        "Authorization": f"Bearer {settings.SUPABASE_SERVICE_ROLE_KEY}",
        "Content-Type": mime,
        "x-upsert": "true",
    }

    max_retries = 3
    for attempt in range(max_retries):
        try:
            with httpx.Client(http2=False, timeout=90.0) as client:
                res = client.post(url, headers=headers, content=content)
                if res.status_code in (200, 201):
                    return
                if attempt == max_retries - 1:
                    res.raise_for_status()
        except Exception as e:
            if attempt == max_retries - 1:
                # Intento final de respaldo con el cliente nativo
                try:
                    supabase = get_supabase()
                    supabase.storage.from_("documents").upload(
                        path=storage_path,
                        file=content,
                        file_options={"content-type": mime, "upsert": "true"},
                    )
                    return
                except Exception:
                    raise RuntimeError(f"Error al guardar archivo en Storage: {e}")
            time.sleep(1.0 * (attempt + 1))

def download_storage_file(storage_path: str) -> bytes:
    settings = load_settings()
    url = f"{settings.SUPABASE_URL.rstrip('/')}/storage/v1/object/documents/{storage_path}"
    headers = {
        "Authorization": f"Bearer {settings.SUPABASE_SERVICE_ROLE_KEY}",
    }
    try:
        with httpx.Client(http2=False, timeout=90.0) as client:
            res = client.get(url, headers=headers)
            if res.status_code == 200:
                return res.content
    except Exception:
        pass

    supabase = get_supabase()
    return supabase.storage.from_("documents").download(storage_path)

def remove_storage_files(storage_paths: list[str]) -> None:
    settings = load_settings()
    url = f"{settings.SUPABASE_URL.rstrip('/')}/storage/v1/object/documents"
    headers = {
        "Authorization": f"Bearer {settings.SUPABASE_SERVICE_ROLE_KEY}",
        "Content-Type": "application/json",
    }
    try:
        with httpx.Client(http2=False, timeout=30.0) as client:
            client.request("DELETE", url, headers=headers, json={"prefixes": storage_paths})
    except Exception:
        try:
            supabase = get_supabase()
            supabase.storage.from_("documents").remove(storage_paths)
        except Exception:
            pass

@router.get("/folders/{folder_id}/documents", response_model=list[DocumentResponse])
async def list_documents_in_folder(
    folder_id: str,
    user_id: str = Depends(get_current_user_jwt),
):
    supabase = get_supabase()

    # Verificar pertenencia de la carpeta
    f_res = supabase.table("folders").select("id").eq("id", folder_id).eq("user_id", user_id).execute()
    if not f_res.data:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error": {"code": "NOT_FOUND", "message": "Carpeta no encontrada."}},
        )

    res = (
        supabase.table("documents")
        .select("id, folder_id, filename, mime_type, size_bytes, status, error_message, unit_count, created_at")
        .eq("folder_id", folder_id)
        .eq("user_id", user_id)
        .order("created_at", desc=True)
        .execute()
    )
    return res.data or []

@router.post("/folders/{folder_id}/documents", response_model=list[DocumentResponse], status_code=status.HTTP_201_CREATED)
async def upload_documents(
    folder_id: str,
    background_tasks: BackgroundTasks,
    files: list[UploadFile] = File(...),
    user_id: str = Depends(get_current_user_jwt),
):
    settings = load_settings()
    supabase = get_supabase()

    # Verificar pertenencia de la carpeta
    f_res = supabase.table("folders").select("id").eq("id", folder_id).eq("user_id", user_id).execute()
    if not f_res.data:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error": {"code": "NOT_FOUND", "message": "Carpeta no encontrada."}},
        )

    max_bytes = settings.MAX_UPLOAD_MB * 1024 * 1024
    created_docs: list[DocumentResponse] = []

    for file in files:
        filename = file.filename or "archivo_sin_nombre"
        ext = os.path.splitext(filename)[1].lower()

        if ext not in ALLOWED_EXTENSIONS:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail={"error": {"code": "INVALID_EXTENSION", "message": f"Formato no permitido: {ext}. Solo se admiten: {', '.join(sorted(ALLOWED_EXTENSIONS))}"}},
            )

        content = await file.read()
        size_bytes = len(content)

        if size_bytes > max_bytes:
            raise HTTPException(
                status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                detail={"error": {"code": "FILE_TOO_LARGE", "message": f"El archivo {filename} supera el límite máximo de {settings.MAX_UPLOAD_MB} MB."}},
            )

        doc_id = str(uuid.uuid4())
        storage_path = f"{user_id}/{folder_id}/{doc_id}/{filename}"

        # 1. Subir a Supabase Storage (usando HTTP/1.1 para evitar problemas de SSL con HTTP/2)
        try:
            mime = file.content_type or "application/octet-stream"
            upload_storage_file(storage_path, content, mime)
        except Exception as e:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail={"error": {"code": "STORAGE_ERROR", "message": f"Error al guardar archivo en Storage: {e}"}},
            )

        # 2. Insertar fila en tabla 'documents' con status='pending'
        insert_res = (
            supabase.table("documents")
            .insert({
                "id": doc_id,
                "user_id": user_id,
                "folder_id": folder_id,
                "filename": filename,
                "mime_type": mime,
                "size_bytes": size_bytes,
                "storage_path": storage_path,
                "status": "pending",
            })
            .execute()
        )

        if not insert_res.data:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail={"error": {"code": "DB_ERROR", "message": f"Error registrando documento {filename} en base de datos."}},
            )

        row = insert_res.data[0]
        created_docs.append(DocumentResponse(**row))

        # 3. Lanzar procesamiento en segundo plano
        background_tasks.add_task(
            process_document_task,
            document_id=doc_id,
            file_bytes=content,
            filename=filename,
            user_id=user_id,
            folder_id=folder_id,
        )

    return created_docs

@router.delete("/documents/{document_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_document(
    document_id: str,
    user_id: str = Depends(get_current_user_jwt),
):
    supabase = get_supabase()

    # Buscar documento
    doc_res = (
        supabase.table("documents")
        .select("id, storage_path")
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
    storage_path = doc.get("storage_path")

    # Borrar de Storage
    if storage_path:
        remove_storage_files([storage_path])

    # Borrar fila en BD (chunks se borran vía ON DELETE CASCADE)
    supabase.table("documents").delete().eq("id", document_id).eq("user_id", user_id).execute()
    return None

@router.post("/documents/{document_id}/reprocess", response_model=DocumentResponse)
async def reprocess_document(
    document_id: str,
    background_tasks: BackgroundTasks,
    user_id: str = Depends(get_current_user_jwt),
):
    supabase = get_supabase()

    doc_res = (
        supabase.table("documents")
        .select("id, folder_id, filename, mime_type, size_bytes, storage_path, status, error_message, unit_count, created_at")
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
    storage_path = doc["storage_path"]

    # 1. Borrar chunks anteriores
    supabase.table("chunks").delete().eq("document_id", document_id).eq("user_id", user_id).execute()

    # 2. Descargar archivo de Storage
    try:
        file_bytes = download_storage_file(storage_path)
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail={"error": {"code": "STORAGE_DOWNLOAD_ERROR", "message": f"No se pudo descargar el archivo de Storage: {e}"}},
        )

    # 3. Actualizar a pending
    supabase.table("documents").update({"status": "pending", "error_message": None}).eq("id", document_id).execute()

    # 4. Lanzar tarea en segundo plano
    background_tasks.add_task(
        process_document_task,
        document_id=document_id,
        file_bytes=file_bytes,
        filename=doc["filename"],
        user_id=user_id,
        folder_id=doc["folder_id"],
    )

    doc["status"] = "pending"
    doc["error_message"] = None
    return DocumentResponse(**doc)
