import io
import re
import time
import edge_tts
from groq import AsyncGroq
from app.config import load_settings

_groq_client: AsyncGroq | None = None


def get_groq_client() -> AsyncGroq:
    """Retorna el cliente asíncrono singleton de Groq."""
    global _groq_client
    if _groq_client is None:
        settings = load_settings()
        if not settings.GROQ_API_KEY:
            raise ValueError("GROQ_API_KEY no está configurada en las variables de entorno.")
        _groq_client = AsyncGroq(api_key=settings.GROQ_API_KEY)
    return _groq_client


async def transcribe_audio(
    audio_bytes: bytes,
    filename: str = "speech.wav",
    language: str = "es",
) -> tuple[str, float]:
    """
    Transcribe audio PCM/WAV/WebM usando Groq Whisper (whisper-large-v3-turbo).
    Retorna (texto_transcrito, latencia_ms).
    """
    settings = load_settings()
    client = get_groq_client()
    t0 = time.perf_counter()

    audio_file = io.BytesIO(audio_bytes)
    audio_file.name = filename

    transcription = await client.audio.transcriptions.create(
        file=(filename, audio_file.read()),
        model=settings.GROQ_STT_MODEL,
        language=language,
        response_format="text",
    )

    latency_ms = (time.perf_counter() - t0) * 1000.0
    text = transcription.strip() if isinstance(transcription, str) else str(transcription).strip()
    return text, round(latency_ms, 1)


async def synthesize_speech(
    text: str,
    voice: str | None = None,
    rate: str = "+12%",
) -> tuple[bytes, float]:
    """
    Sintetiza texto en español a audio MP3.
    - Por defecto usa edge-tts (gratis, rápido con rate=+12%).
    - Si voice empieza por 'openai:', usa gpt-4o-mini-tts con instrucciones conversacionales.
    Retorna (audio_mp3_bytes, latencia_ms).
    """
    clean_text = clean_text_for_tts(text)
    if not clean_text:
        return b"", 0.0

    settings = load_settings()
    selected_voice = voice or settings.EDGE_TTS_VOICE
    t0 = time.perf_counter()

    if selected_voice.startswith("openai:"):
        from app.llm import get_async_openai_client

        oa_voice = selected_voice.split(":", 1)[1].strip() or "coral"
        oa_client = get_async_openai_client()
        resp = await oa_client.audio.speech.create(
            model="gpt-4o-mini-tts",
            voice=oa_voice,
            input=clean_text,
            instructions=(
                "Habla en español latinoamericano con un tono cálido, cercano, "
                "conversacional y natural, como un profesor explicando en persona, "
                "sin sonar robótico ni monótono."
            ),
            response_format="mp3",
        )
        audio_bytes = resp.content
        latency_ms = (time.perf_counter() - t0) * 1000.0
        return audio_bytes, round(latency_ms, 1)

    communicate = edge_tts.Communicate(clean_text, selected_voice, rate=rate)
    chunks: list[bytes] = []
    async for chunk in communicate.stream():
        if chunk.get("type") == "audio":
            data = chunk.get("data")
            if data:
                chunks.append(data)

    latency_ms = (time.perf_counter() - t0) * 1000.0
    return b"".join(chunks), round(latency_ms, 1)


def clean_text_for_tts(text: str) -> str:
    """Limpia markdown básico para que el TTS suene natural al leerse en voz alta."""
    cleaned = re.sub(r"\*\*(.+?)\*\*", r"\1", text)
    cleaned = re.sub(r"\*(.+?)\*", r"\1", cleaned)
    cleaned = re.sub(r"`(.+?)`", r"\1", cleaned)
    cleaned = re.sub(r"^#{1,6}\s+", "", cleaned, flags=re.MULTILINE)
    cleaned = re.sub(r"\s+", " ", cleaned)
    return cleaned.strip()


class SentenceBuffer:
    """
    Agrupa tokens en streaming de GPT en frases o cláusulas completas
    para iniciar la síntesis TTS sin cortar palabras ni esperar toda la respuesta.
    """

    _SENTENCE_END_RE = re.compile(r"(?<=[.!?])\s+|\n+")
    _CLAUSE_END_RE = re.compile(r"(?<=[,;:])\s+")

    def __init__(self, min_chars: int = 22, max_clause_chars: int = 95) -> None:
        self._buf = ""
        self._min_chars = min_chars
        self._max_clause_chars = max_clause_chars
        self._emitted_first = False

    def feed(self, token: str) -> list[str]:
        """Agrega un fragmento de texto y devuelve las frases listas para TTS."""
        self._buf += token
        ready: list[str] = []

        while True:
            # Para la primera frase, cortar rápido en coma o punto para arrancar el audio cuanto antes
            if not self._emitted_first:
                fast_match = re.search(r"(?<=[.!?,;:])\s+|\n+", self._buf)
                if fast_match and fast_match.start() >= 10:
                    first = self._buf[: fast_match.start()].strip()
                    self._buf = self._buf[fast_match.end() :]
                    if first:
                        self._emitted_first = True
                        ready.append(first)
                        continue

            match = self._SENTENCE_END_RE.search(self._buf)
            if match and match.start() >= self._min_chars:
                sentence = self._buf[: match.start()].strip()
                self._buf = self._buf[match.end() :]
                if sentence:
                    self._emitted_first = True
                    ready.append(sentence)
                continue

            if len(self._buf) >= self._max_clause_chars:
                clause_match = self._CLAUSE_END_RE.search(self._buf, self._min_chars)
                if clause_match:
                    clause = self._buf[: clause_match.start()].strip()
                    self._buf = self._buf[clause_match.end() :]
                    if clause:
                        self._emitted_first = True
                        ready.append(clause)
                    continue

            break

        return ready

    def flush(self) -> str:
        """Devuelve el resto pendiente al finalizar el stream."""
        rem = self._buf.strip()
        self._buf = ""
        return rem


class SlideMarkerParser:
    """
    Extrae marcadores [[SLIDE:N]] de un stream de texto de GPT incluso si
    llegan divididos entre varios tokens, sin dejar que pasen al TTS ni al chat.
    Emite eventos ('text', str) y ('slide', int).
    """

    _MARKER_RE = re.compile(r"\[\[SLIDE:(\d+)\]\]")

    def __init__(self) -> None:
        self._buf = ""

    def feed(self, token: str) -> list[tuple[str, str | int]]:
        self._buf += token
        events: list[tuple[str, str | int]] = []

        while self._buf:
            match = self._MARKER_RE.search(self._buf)
            if match:
                before = self._buf[: match.start()]
                if before:
                    events.append(("text", before))
                events.append(("slide", int(match.group(1))))
                self._buf = self._buf[match.end() :]
                continue

            # Si el final del buffer puede ser el inicio de [[SLIDE:N]], retenerlo hasta el próximo token
            hold_idx = -1
            max_tail = min(len(self._buf), 20)
            for idx in range(len(self._buf) - max_tail, len(self._buf)):
                tail = self._buf[idx:]
                if "[[SLIDE:".startswith(tail) or re.fullmatch(r"\[\[SLIDE:\d*\]?", tail):
                    hold_idx = idx
                    break

            if hold_idx != -1:
                prefix = self._buf[:hold_idx]
                if prefix:
                    events.append(("text", prefix))
                self._buf = self._buf[hold_idx:]
                break

            events.append(("text", self._buf))
            self._buf = ""

        return events

    def flush(self) -> list[tuple[str, str | int]]:
        events: list[tuple[str, str | int]] = []
        if self._buf:
            cleaned = self._MARKER_RE.sub("", self._buf)
            if cleaned:
                events.append(("text", cleaned))
            self._buf = ""
        return events
