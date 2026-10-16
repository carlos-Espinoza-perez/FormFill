from supabase import create_client, Client
from app.config import load_settings

_supabase_client: Client | None = None

def get_supabase() -> Client:
    global _supabase_client
    settings = load_settings()
    if not settings.SUPABASE_URL or not settings.SUPABASE_SERVICE_ROLE_KEY:
        raise RuntimeError("SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY son obligatorias para conectar a la base de datos.")
    
    if _supabase_client is None:
        _supabase_client = create_client(settings.SUPABASE_URL, settings.SUPABASE_SERVICE_ROLE_KEY)
    
    # Asegurar SIEMPRE que postgrest mantenga la service_role key y nunca sea sobreescrita por auth
    _supabase_client.postgrest.auth(settings.SUPABASE_SERVICE_ROLE_KEY)
    return _supabase_client
