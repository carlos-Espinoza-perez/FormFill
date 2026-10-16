"""
Script de verificación opcional de conectividad con OpenAI (Embeddings y Chat Luna).
Uso: python -m app.check_openai
"""
import sys
from app.config import load_settings
from app import llm

def main():
    print("=" * 60)
    print("FormFill AI - Comprobación de Conectividad con OpenAI")
    print("=" * 60)

    try:
        settings = load_settings()
        print(f"-> Modelo de Chat: {settings.OPENAI_CHAT_MODEL}")
        print(f"-> Nivel de Razonamiento: {settings.OPENAI_REASONING_EFFORT}")
        print(f"-> Modelo de Embeddings: {settings.OPENAI_EMBEDDING_MODEL}")
        print(f"-> Dimensión esperada: {settings.EMBEDDING_DIM}")

        if not settings.OPENAI_API_KEY:
            print("\n[ERROR] OPENAI_API_KEY no está configurada en .env.")
            sys.exit(1)

        # 1. Probar Embeddings
        print("\n1. Probando modelo de Embeddings...")
        test_text = ["Prueba de generación de embeddings para FormFill AI."]
        embs = llm.embed_texts(test_text)
        if not embs or len(embs[0]) != settings.EMBEDDING_DIM:
            print(f"[ERROR] Dimensión obtenida ({len(embs[0]) if embs else 0}) no coincide con {settings.EMBEDDING_DIM}")
            sys.exit(1)
        print(f"   [OK] Embeddings generados exitosamente. Dimensión: {len(embs[0])}")

        # 2. Probar Generación con Luna / Responses API
        print(f"\n2. Probando generación estructurada con {settings.OPENAI_CHAT_MODEL}...")
        test_schema = {
            "type": "object",
            "properties": {
                "status": {"type": "string"},
                "message": {"type": "string"}
            },
            "required": ["status", "message"],
            "additionalProperties": False
        }
        res = llm.generate_structured(
            system_prompt="Eres un asistente de prueba. Responde con status 'ok' y un mensaje breve en español.",
            user_prompt="Comprueba conectividad para FormFill AI.",
            schema=test_schema
        )
        print(f"   [OK] Respuesta del modelo recibida: {res}")

        print("\n" + "=" * 60)
        print("¡Todas las verificaciones de OpenAI fueron EXITOSAS!")
        print("=" * 60)

    except Exception as e:
        print(f"\n[FALLO] Error durante la comprobación: {e}")
        sys.exit(1)

if __name__ == "__main__":
    main()
