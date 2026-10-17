import jwt
import pytest
from unittest.mock import MagicMock, patch
from fastapi import HTTPException
from app.auth import get_current_user_jwt, get_current_user_api_token, check_rate_limit, hash_token, generate_api_token
from app.config import load_settings

@pytest.fixture
def settings():
    return load_settings()

@pytest.mark.asyncio
async def test_jwt_auth_valid_owner(settings):
    payload = {"sub": settings.OWNER_USER_ID, "role": "authenticated"}
    secret = settings.SUPABASE_JWT_SECRET or "super-secret-jwt-key-for-local-testing-purposes-1234"
    token = jwt.encode(payload, secret, algorithm="HS256")

    with patch.object(settings, "SUPABASE_JWT_SECRET", secret):
        user_id = await get_current_user_jwt(f"Bearer {token}")
        assert user_id == settings.OWNER_USER_ID

@pytest.mark.asyncio
async def test_jwt_auth_non_owner_forbidden(settings):
    payload = {"sub": "00000000-0000-0000-0000-000000000002", "role": "authenticated"}
    secret = settings.SUPABASE_JWT_SECRET or "super-secret-jwt-key-for-local-testing-purposes-1234"
    token = jwt.encode(payload, secret, algorithm="HS256")

    with patch.object(settings, "SUPABASE_JWT_SECRET", secret):
        with pytest.raises(HTTPException) as exc_info:
            await get_current_user_jwt(f"Bearer {token}")
        assert exc_info.value.status_code == 403
        assert exc_info.value.detail["error"]["code"] == "FORBIDDEN"

@pytest.mark.asyncio
async def test_jwt_auth_invalid_signature(monkeypatch):
    monkeypatch.setenv("SUPABASE_JWT_SECRET", "a_test_jwt_secret_key_at_least_32_bytes_long_123")
    import app.config
    app.config.settings = None
    token = jwt.encode({"sub": "anyone"}, "wrong_secret_key_at_least_32_bytes_long_123", algorithm="HS256")
    with pytest.raises(HTTPException) as exc_info:
        await get_current_user_jwt(f"Bearer {token}")
    assert exc_info.value.status_code in (401, 403)
    app.config.settings = None

@pytest.mark.asyncio
async def test_jwt_auth_missing_header():
    with pytest.raises(HTTPException) as exc_info:
        await get_current_user_jwt(None)
    assert exc_info.value.status_code == 401

@pytest.mark.asyncio
async def test_api_token_format():
    plain, t_hash = generate_api_token()
    assert plain.startswith("ffa_")
    assert len(plain) > 30
    assert hash_token(plain) == t_hash

@pytest.mark.asyncio
async def test_api_token_auth_valid():
    plain, t_hash = generate_api_token()
    mock_supabase = MagicMock()
    mock_supabase.table().select().eq().is_().execute.return_value.data = [
        {"id": "tok-1", "user_id": "user-123", "revoked_at": None}
    ]

    with patch("app.auth.get_supabase", return_value=mock_supabase):
        user_id = await get_current_user_api_token(f"Bearer {plain}")
        assert user_id == "user-123"

@pytest.mark.asyncio
async def test_api_token_auth_revoked_or_missing():
    plain, _ = generate_api_token()
    mock_supabase = MagicMock()
    mock_supabase.table().select().eq().is_().execute.return_value.data = []

    with patch("app.auth.get_supabase", return_value=mock_supabase):
        with pytest.raises(HTTPException) as exc_info:
            await get_current_user_api_token(f"Bearer {plain}")
        assert exc_info.value.status_code == 401

def test_rate_limiting():
    token_hash = "sample_test_hash_for_rate_limit"
    limit = 5

    # Permitir hasta el límite
    for _ in range(limit):
        check_rate_limit(token_hash, limit)

    # El siguiente debe fallar con 429
    with pytest.raises(HTTPException) as exc_info:
        check_rate_limit(token_hash, limit)
    assert exc_info.value.status_code == 429
    assert exc_info.value.detail["error"]["code"] == "RATE_LIMITED"
