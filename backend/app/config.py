from pydantic_settings import BaseSettings, SettingsConfigDict
from pydantic import Field, ValidationError
import sys

class Settings(BaseSettings):
    SUPABASE_URL: str = Field(default="")
    SUPABASE_SERVICE_ROLE_KEY: str = Field(default="")
    SUPABASE_JWT_SECRET: str = Field(default="")
    OWNER_USER_ID: str = Field(default="")
    OPENAI_API_KEY: str = Field(default="")
    GROQ_API_KEY: str = Field(default="")
    GEMINI_API_KEY: str = Field(default="")
    GEMINI_TTS_MODEL: str = "gemini-2.5-flash-preview-tts"
    GROQ_STT_MODEL: str = "whisper-large-v3-turbo"
    EDGE_TTS_VOICE: str = "es-MX-DaliaNeural"

    # Sin valores por defecto en código según sección 5:
    OPENAI_CHAT_MODEL: str
    OPENAI_REASONING_EFFORT: str
    OPENAI_EMBEDDING_MODEL: str

    EMBEDDING_DIM: int = 1536
    WEB_ORIGIN: str = "http://localhost:5173"
    MAX_UPLOAD_MB: int = 25
    MAX_QUESTIONS_PER_REQUEST: int = 60
    RATE_LIMIT_PER_MIN: int = 30

    model_config = SettingsConfigDict(
        env_file=(".env", "../.env"),
        env_file_encoding="utf-8",
        extra="ignore"
    )

def get_settings() -> Settings:
    try:
        return Settings()
    except ValidationError as e:
        sys.stderr.write(
            "\n[ERROR DE CONFIGURACIÓN] Faltan variables de entorno obligatorias:\n"
            "OPENAI_CHAT_MODEL, OPENAI_REASONING_EFFORT y OPENAI_EMBEDDING_MODEL "
            "deben estar definidas en el archivo .env sin valores por defecto.\n"
            f"Detalle técnico: {e}\n\n"
        )
        raise

settings: Settings | None = None

def load_settings() -> Settings:
    global settings
    if settings is None:
        settings = get_settings()
    return settings
