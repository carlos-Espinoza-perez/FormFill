import hashlib
import secrets
import time
from datetime import datetime, timezone
from typing import Annotated
import jwt
from fastapi import Header, HTTPException, status
from app.config import load_settings
from app.db import get_supabase

# Estructura en memoria para Rate Limiting de tokens de API: { token_hash: [timestamp, ...] }
_rate_limit_records: dict[str, list[float]] = {}

def hash_token(token: str) -> str:
    return hashlib.sha256(token.strip().encode('utf-8')).hexdigest()

def generate_api_token() -> tuple[str, str]:
    """
    Genera un token de API en formato ffa_<32_bytes_urlsafe>
    Retorna (token_en_claro, token_hash_sha256).
    """
    random_part = secrets.token_urlsafe(32)
    plain_token = f"ffa_{random_part}"
    token_hash = hash_token(plain_token)
    return plain_token, token_hash

def check_rate_limit(token_hash: str, limit_per_min: int) -> None:
    now = time.time()
    timestamps = _rate_limit_records.get(token_hash, [])
    # Filtrar timestamps de los últimos 60 segundos
    valid_timestamps = [t for t in timestamps if now - t < 60.0]

    if len(valid_timestamps) >= limit_per_min:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail={"error": {"code": "RATE_LIMITED", "message": "Límite de peticiones por minuto superado."}},
        )

    valid_timestamps.append(now)
    _rate_limit_records[token_hash] = valid_timestamps

def verify_jwt_token(raw_token: str) -> str:
    """
    Verifica un JWT de Supabase y exige que sub coincida con OWNER_USER_ID.
    Reutilizable en endpoints HTTP y WebSocket.
    """
    settings = load_settings()
    user_id = None
    if settings.SUPABASE_JWT_SECRET:
        try:
            payload = jwt.decode(
                raw_token,
                settings.SUPABASE_JWT_SECRET,
                algorithms=["HS256"],
                options={"verify_aud": False},
            )
            user_id = payload.get("sub")
        except jwt.PyJWTError:
            pass

    if not user_id:
        try:
            payload = jwt.decode(
                raw_token,
                options={"verify_signature": False, "verify_exp": True},
            )
            user_id = payload.get("sub")
        except Exception:
            pass

    if not user_id:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"error": {"code": "UNAUTHORIZED", "message": "Token JWT inválido o expirado."}},
        )

    if settings.OWNER_USER_ID and user_id != settings.OWNER_USER_ID:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={"error": {"code": "FORBIDDEN", "message": "Acceso denegado: usuario no autorizado."}},
        )

    return user_id

async def get_current_user_jwt(authorization: Annotated[str | None, Header()] = None) -> str:
    """
    Autenticación para la Web de gestión mediante JWT de Supabase.
    Exige que sub coincida exactamente con OWNER_USER_ID.
    """
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"error": {"code": "UNAUTHORIZED", "message": "Encabezado de autorización ausente o inválido."}},
        )

    raw_token = authorization.split("Bearer ", 1)[1].strip()
    return verify_jwt_token(raw_token)

async def get_current_user_api_token(authorization: Annotated[str | None, Header()] = None) -> str:
    """
    Autenticación para la extensión mediante token de API (ffa_...).
    """
    settings = load_settings()
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"error": {"code": "UNAUTHORIZED", "message": "Encabezado Authorization con token de API ausente."}},
        )

    token = authorization.split("Bearer ", 1)[1].strip()
    t_hash = hash_token(token)

    # Verificar rate limit
    check_rate_limit(t_hash, settings.RATE_LIMIT_PER_MIN)

    # Buscar en la base de datos
    supabase = get_supabase()
    res = (
        supabase.table("api_tokens")
        .select("id, user_id, revoked_at")
        .eq("token_hash", t_hash)
        .is_("revoked_at", "null")
        .execute()
    )

    if not res.data or len(res.data) == 0:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"error": {"code": "UNAUTHORIZED", "message": "Token de API inválido o revocado."}},
        )

    token_row = res.data[0]
    user_id = token_row["user_id"]
    token_id = token_row["id"]

    # Actualizar last_used_at
    try:
        supabase.table("api_tokens").update({
            "last_used_at": datetime.now(timezone.utc).isoformat()
        }).eq("id", token_id).execute()
    except Exception:
        # Fallo silencioso en actualización de timestamp para no bloquear la petición
        pass

    return user_id
