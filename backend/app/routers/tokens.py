from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, status
from app.auth import get_current_user_jwt, generate_api_token
from app.db import get_supabase
from app.models import TokenCreateRequest, TokenCreateResponse, TokenListItem

router = APIRouter(prefix="/tokens", tags=["API Tokens"])

@router.get("", response_model=list[TokenListItem])
async def list_tokens(user_id: str = Depends(get_current_user_jwt)):
    supabase = get_supabase()
    res = (
        supabase.table("api_tokens")
        .select("id, name, created_at, last_used_at, revoked_at")
        .eq("user_id", user_id)
        .order("created_at", desc=True)
        .execute()
    )
    return res.data or []

@router.post("", response_model=TokenCreateResponse, status_code=status.HTTP_201_CREATED)
async def create_token(
    payload: TokenCreateRequest,
    user_id: str = Depends(get_current_user_jwt),
):
    plain_token, t_hash = generate_api_token()
    supabase = get_supabase()

    res = (
        supabase.table("api_tokens")
        .insert({
            "user_id": user_id,
            "name": payload.name.strip(),
            "token_hash": t_hash,
        })
        .execute()
    )

    if not res.data:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail={"error": {"code": "DB_ERROR", "message": "No se pudo crear el token."}},
        )

    row = res.data[0]
    return TokenCreateResponse(
        id=row["id"],
        name=row["name"],
        token=plain_token,
    )

@router.delete("/{token_id}", status_code=status.HTTP_204_NO_CONTENT)
async def revoke_token(token_id: str, user_id: str = Depends(get_current_user_jwt)):
    supabase = get_supabase()
    now_iso = datetime.now(timezone.utc).isoformat()

    res = (
        supabase.table("api_tokens")
        .update({"revoked_at": now_iso})
        .eq("id", token_id)
        .eq("user_id", user_id)
        .execute()
    )

    if not res.data:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error": {"code": "NOT_FOUND", "message": "Token no encontrado."}},
        )
    return None
