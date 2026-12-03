import json
import logging
import time
from typing import Any, AsyncIterator
import openai
from app.config import load_settings

logger = logging.getLogger(__name__)

_openai_client: openai.OpenAI | None = None
_async_openai_client: openai.AsyncOpenAI | None = None

def get_openai_client() -> openai.OpenAI:
    global _openai_client
    if _openai_client is None:
        settings = load_settings()
        if not settings.OPENAI_API_KEY:
            raise ValueError("OPENAI_API_KEY no está configurada en las variables de entorno.")
        _openai_client = openai.OpenAI(api_key=settings.OPENAI_API_KEY)
    return _openai_client

def get_async_openai_client() -> openai.AsyncOpenAI:
    global _async_openai_client
    if _async_openai_client is None:
        settings = load_settings()
        if not settings.OPENAI_API_KEY:
            raise ValueError("OPENAI_API_KEY no está configurada en las variables de entorno.")
        _async_openai_client = openai.AsyncOpenAI(api_key=settings.OPENAI_API_KEY)
    return _async_openai_client

def embed_texts(texts: list[str]) -> list[list[float]]:
    """
    Genera embeddings en lotes de máximo 100 textos con reintentos exponenciales
    ante errores 429 y 5xx.
    """
    if not texts:
        return []

    settings = load_settings()
    client = get_openai_client()
    batch_size = 100
    all_embeddings: list[list[float]] = []

    for i in range(0, len(texts), batch_size):
        batch = texts[i : i + batch_size]
        max_retries = 3
        backoff = 1.0

        for attempt in range(max_retries + 1):
            try:
                response = client.embeddings.create(
                    model=settings.OPENAI_EMBEDDING_MODEL,
                    input=batch,
                )
                batch_embeddings = [item.embedding for item in response.data]
                all_embeddings.extend(batch_embeddings)
                break
            except (openai.RateLimitError, openai.InternalServerError) as e:
                if attempt == max_retries:
                    raise RuntimeError(
                        f"Error persistente al generar embeddings tras {max_retries} reintentos: {e}"
                    )
                time.sleep(backoff)
                backoff *= 2.0
            except openai.APIError as e:
                raise RuntimeError(f"Error en la API de OpenAI al generar embeddings: {e}")

    return all_embeddings

def generate_structured(system_prompt: str, user_prompt: str, schema: dict[str, Any]) -> dict[str, Any]:
    """
    Genera una respuesta estructurada utilizando el modelo de razonamiento
    mediante la Responses API de OpenAI y Structured Outputs estricto.
    """
    settings = load_settings()
    client = get_openai_client()

    max_retries = 2
    for attempt in range(max_retries + 1):
        try:
            # 1. Intento primario con Responses API
            response = client.responses.create(
                model=settings.OPENAI_CHAT_MODEL,
                instructions=system_prompt,
                input=user_prompt,
                reasoning={"effort": settings.OPENAI_REASONING_EFFORT},
                max_output_tokens=4000,
                text={
                    "format": {
                        "type": "json_schema",
                        "name": "form_answers",
                        "strict": True,
                        "schema": schema,
                    }
                },
            )

            # Verificar si la respuesta quedó incompleta por límite de tokens
            status = getattr(response, "status", None)
            if status == "incomplete":
                if attempt < max_retries:
                    time.sleep(1.0)
                    continue
                raise RuntimeError("La respuesta del modelo quedó incompleta por exceder max_output_tokens.")

            # Extraer contenido de la respuesta
            output_text = None
            if hasattr(response, "output_text") and isinstance(response.output_text, str):
                output_text = response.output_text
            elif hasattr(response, "output") and response.output:
                for item in response.output:
                    if getattr(item, "type", None) == "message":
                        content = getattr(item, "content", [])
                        for part in content:
                            text_val = getattr(part, "text", None)
                            if isinstance(text_val, str):
                                output_text = text_val
                                break

            if not output_text:
                raise RuntimeError("El modelo no devolvió texto en la respuesta.")

            try:
                return json.loads(output_text)
            except json.JSONDecodeError:
                if attempt < max_retries:
                    continue
                raise RuntimeError(f"El modelo no devolvió un JSON válido: {output_text[:200]}")

        except openai.BadRequestError as e:
            err_msg = str(e).lower()
            if "reasoning" in err_msg or "parameter" in err_msg or "responses" in err_msg:
                # Si el endpoint o parámetro es rechazado, intentar con Chat Completions estricto
                try:
                    chat_resp = client.chat.completions.create(
                        model=settings.OPENAI_CHAT_MODEL,
                        messages=[
                            {"role": "system", "content": system_prompt},
                            {"role": "user", "content": user_prompt},
                        ],
                        response_format={
                            "type": "json_schema",
                            "json_schema": {
                                "name": "form_answers",
                                "strict": True,
                                "schema": schema,
                            },
                        },
                    )
                    raw_content = chat_resp.choices[0].message.content or "{}"
                    return json.loads(raw_content)
                except Exception as chat_err:
                    raise RuntimeError(f"Error de parámetro o esquema en OpenAI: {chat_err}")
            raise RuntimeError(f"Petición rechazada por OpenAI ({settings.OPENAI_CHAT_MODEL}): {e}")
        except (openai.RateLimitError, openai.InternalServerError) as e:
            if attempt == max_retries:
                raise RuntimeError(f"Error de servicio en OpenAI tras reintentos: {e}")
            time.sleep(1.5)

    raise RuntimeError("No se pudo obtener una respuesta válida del modelo tras múltiples intentos.")

def generate_chat_reply(system_prompt: str, user_prompt: str, history: list[dict[str, str]] | None = None) -> str:
    """
    Genera una respuesta conversacional fluida basada en el contexto de documentos.
    """
    settings = load_settings()
    client = get_openai_client()

    messages = [{"role": "system", "content": system_prompt}]
    if history:
        for msg in history[-6:]:
            if msg.get("role") in ("user", "assistant") and msg.get("content"):
                messages.append({"role": msg["role"], "content": msg["content"]})
    messages.append({"role": "user", "content": user_prompt})

    try:
        response = client.responses.create(
            model=settings.OPENAI_CHAT_MODEL,
            instructions=system_prompt,
            input=user_prompt,
            reasoning={"effort": settings.OPENAI_REASONING_EFFORT},
            max_output_tokens=3000,
        )
        if hasattr(response, "output_text") and isinstance(response.output_text, str) and response.output_text.strip():
            return response.output_text.strip()
    except Exception:
        pass

    chat_resp = client.chat.completions.create(
        model=settings.OPENAI_CHAT_MODEL,
        messages=messages,
    )
    return (chat_resp.choices[0].message.content or "").strip()


async def stream_chat_reply(
    system_prompt: str,
    user_prompt: str,
    history: list[dict[str, str]] | None = None,
    usage_out: dict[str, int] | None = None,
) -> AsyncIterator[str]:
    """
    Genera una respuesta conversacional en streaming (tokens progresivos)
    usando AsyncOpenAI para alimentar el motor TTS sin esperar toda la respuesta.
    """
    settings = load_settings()
    client = get_async_openai_client()

    messages: list[dict[str, str]] = [{"role": "system", "content": system_prompt}]
    if history:
        for msg in history[-10:]:
            if msg.get("role") in ("user", "assistant") and msg.get("content"):
                messages.append({"role": msg["role"], "content": msg["content"]})
    messages.append({"role": "user", "content": user_prompt})

    yielded_any = False
    try:
        input_items = [
            {"role": m["role"], "content": m["content"]}
            for m in messages
            if m["role"] != "system"
        ]
        stream = await client.responses.create(
            model=settings.OPENAI_CHAT_MODEL,
            instructions=system_prompt,
            input=input_items,
            reasoning={"effort": settings.OPENAI_REASONING_EFFORT},
            max_output_tokens=2000,
            stream=True,
        )
        async for event in stream:
            ev_type = getattr(event, "type", None)
            if ev_type == "response.output_text.delta":
                delta = getattr(event, "delta", "")
                if delta:
                    yielded_any = True
                    yield delta
            elif ev_type == "response.completed" and usage_out is not None:
                resp_obj = getattr(event, "response", None)
                usage = getattr(resp_obj, "usage", None)
                if usage:
                    usage_out["inputTokens"] = int(getattr(usage, "input_tokens", 0) or 0)
                    usage_out["outputTokens"] = int(getattr(usage, "output_tokens", 0) or 0)
                    usage_out["totalTokens"] = int(getattr(usage, "total_tokens", 0) or 0)
        if yielded_any:
            return
    except Exception as e:
        if yielded_any:
            raise
        logger.debug("Fallback a chat.completions streaming: %s", e)

    chat_stream = await client.chat.completions.create(
        model=settings.OPENAI_CHAT_MODEL,
        messages=messages,
        stream=True,
        stream_options={"include_usage": True},
    )
    async for chunk in chat_stream:
        if usage_out is not None and getattr(chunk, "usage", None):
            u = chunk.usage
            usage_out["inputTokens"] = int(getattr(u, "prompt_tokens", 0) or 0)
            usage_out["outputTokens"] = int(getattr(u, "completion_tokens", 0) or 0)
            usage_out["totalTokens"] = int(getattr(u, "total_tokens", 0) or 0)
        if chunk.choices and chunk.choices[0].delta:
            content = chunk.choices[0].delta.content
            if content:
                yield content
