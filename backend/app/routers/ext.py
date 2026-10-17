from fastapi import APIRouter, Depends, HTTPException, status
from supabase import create_client
from app.auth import get_current_user_api_token, generate_api_token
from app.config import load_settings
from app.db import get_supabase
from app.models import (
    FolderSummary,
    AnswerRequest,
    AnswerResponse,
    ExtensionLoginRequest,
    ExtensionLoginResponse,
)
from app.services.answering import answer_form_questions

router = APIRouter(prefix="/ext", tags=["Extension"])

@router.post("/login", response_model=ExtensionLoginResponse)
async def ext_login(payload: ExtensionLoginRequest):
    settings = load_settings()
    auth_client = create_client(settings.SUPABASE_URL, settings.SUPABASE_SERVICE_ROLE_KEY)
    try:
        auth_res = auth_client.auth.sign_in_with_password({
            "email": payload.email.strip(),
            "password": payload.password
        })
    except Exception:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"error": {"code": "INVALID_CREDENTIALS", "message": "Correo o contraseña incorrectos."}}
        )

    if not auth_res or not auth_res.user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"error": {"code": "INVALID_CREDENTIALS", "message": "Correo o contraseña incorrectos."}}
        )

    user_id = auth_res.user.id
    if settings.OWNER_USER_ID and user_id != settings.OWNER_USER_ID:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={"error": {"code": "FORBIDDEN", "message": "Acceso denegado: usuario no autorizado."}}
        )

    plain_token, t_hash = generate_api_token()
    supabase = get_supabase()
    supabase.table("api_tokens").insert({
        "user_id": user_id,
        "name": "Extensión Móvil",
        "token_hash": t_hash,
    }).execute()

    folders_res = (
        supabase.table("folders")
        .select("id, name")
        .eq("user_id", user_id)
        .order("name", desc=False)
        .execute()
    )
    folders = folders_res.data or []

    docs_res = (
        supabase.table("documents")
        .select("folder_id")
        .eq("user_id", user_id)
        .eq("status", "ready")
        .execute()
    )
    counts: dict[str, int] = {}
    for doc in (docs_res.data or []):
        f_id = doc["folder_id"]
        counts[f_id] = counts.get(f_id, 0) + 1

    folder_summaries = [
        FolderSummary(
            id=f["id"],
            name=f["name"],
            ready_documents=counts.get(f["id"], 0),
        )
        for f in folders
    ]

    return ExtensionLoginResponse(
        token=plain_token,
        user_id=user_id,
        user_email=auth_res.user.email or payload.email,
        folders=folder_summaries,
    )

@router.get("/folders", response_model=list[FolderSummary])
async def get_ext_folders(user_id: str = Depends(get_current_user_api_token)):
    supabase = get_supabase()

    # Obtener carpetas del usuario
    folders_res = (
        supabase.table("folders")
        .select("id, name")
        .eq("user_id", user_id)
        .order("name", desc=False)
        .execute()
    )
    folders = folders_res.data or []

    # Obtener conteo de documentos listos por carpeta
    docs_res = (
        supabase.table("documents")
        .select("folder_id")
        .eq("user_id", user_id)
        .eq("status", "ready")
        .execute()
    )
    counts: dict[str, int] = {}
    for doc in (docs_res.data or []):
        f_id = doc["folder_id"]
        counts[f_id] = counts.get(f_id, 0) + 1

    return [
        FolderSummary(
            id=f["id"],
            name=f["name"],
            ready_documents=counts.get(f["id"], 0),
        )
        for f in folders
    ]

@router.post("/answer", response_model=AnswerResponse)
async def answer_questions(
    request: AnswerRequest,
    user_id: str = Depends(get_current_user_api_token),
):
    settings = load_settings()

    if len(request.questions) > settings.MAX_QUESTIONS_PER_REQUEST:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail={
                "error": {
                    "code": "TOO_MANY_QUESTIONS",
                    "message": f"Máximo {settings.MAX_QUESTIONS_PER_REQUEST} preguntas por petición.",
                }
            },
        )

    supabase = get_supabase()
    # Verificar que la carpeta pertenezca al usuario
    f_res = (
        supabase.table("folders")
        .select("id")
        .eq("id", request.folder_id)
        .eq("user_id", user_id)
        .execute()
    )
    if not f_res.data:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error": {"code": "NOT_FOUND", "message": "Carpeta no encontrada."}},
        )

    return await answer_form_questions(request, user_id)
