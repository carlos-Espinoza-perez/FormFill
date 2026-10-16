from fastapi import APIRouter, Depends
from app.auth import get_current_user_jwt
from app.db import get_supabase
from app.models import ProfileField, ProfileUpdateRequest

router = APIRouter(prefix="/profile", tags=["Profile"])

@router.get("", response_model=list[ProfileField])
async def get_profile(user_id: str = Depends(get_current_user_jwt)):
    supabase = get_supabase()
    res = (
        supabase.table("profile_fields")
        .select("key, value")
        .eq("user_id", user_id)
        .order("key", desc=False)
        .execute()
    )
    return res.data or []

@router.put("", response_model=list[ProfileField])
async def update_profile(
    payload: ProfileUpdateRequest,
    user_id: str = Depends(get_current_user_jwt),
):
    supabase = get_supabase()

    # Reemplazo total: eliminar campos anteriores e insertar el nuevo conjunto
    supabase.table("profile_fields").delete().eq("user_id", user_id).execute()

    if payload.fields:
        rows = [
            {"user_id": user_id, "key": f.key.strip(), "value": f.value.strip()}
            for f in payload.fields
        ]
        res = supabase.table("profile_fields").insert(rows).execute()
        return [{"key": r["key"], "value": r["value"]} for r in (res.data or [])]

    return []
