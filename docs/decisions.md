# Registro de decisiones de diseño y resolución de ambigüedades

Este archivo documenta las decisiones adoptadas ante situaciones ambiguas o particularidades técnicas encontradas durante la construcción de FormFill AI, siguiendo la regla de adoptar la opción más simple y funcional.

- **D-001 (Decisions API de OpenAI)**: La Decisions API de OpenAI basada en Luna está en beta pública y se descarta para la v1. Se utiliza la Responses API / Structured Outputs estándar para responder preguntas de opción múltiple y otros tipos.
- **D-002 (Modelo de embeddings)**: Se mantiene `text-embedding-3-small` con dimensión 1536 como especificado, al ser el estándar actual de alta eficiencia en OpenAI.
- **D-003 (Gestión de entorno virtual Python)**: Se utiliza `.venv` dentro del directorio `backend/` para aislar las dependencias sin interferir con el entorno global del sistema.
- **D-004 (Polyfill de navegador en extensión)**: WXT provee la abstracción global `browser` / `chrome` para interoperabilidad transparente entre Chrome (MV3) y Firefox. Se mantiene Manifest V3 para ambos perfiles de build.
- **D-005 (Almacenamiento de hash de tokens)**: Se utiliza SHA-256 en hexadecimal estándar para `token_hash` en la tabla `api_tokens`.
- **D-006 (Umbral de similitud en recuperación)**: Se define como 0.20 como constante configurable `MIN_SIMILARITY_THRESHOLD = 0.20` en `services/retrieval.py`.
- **D-007 (Rate limit en memoria)**: Se implementa contador con ventana deslizante de 60 segundos indexado por hash del token de API.
- **D-008 (Target de Firefox)**: WXT compila Firefox en MV2 garantizando compatibilidad total tanto con Firefox Desktop como con Firefox para Android sin incompatibilidades de API en content scripts.
- **D-009 (Upload a Storage con HTTP/1.1)**: En Windows, la subida de buffers binarios mayores a 2 MB con HTTP/2 en OpenSSL provoca errores intermitentes de `SSL: SSLV3_ALERT_BAD_RECORD_MAC`. Se implementó cliente HTTP/1.1 directo con retries para almacenamiento y descarga en Supabase Storage.
- **D-010 (Extracción enriquecida de presentaciones PDF)**: Para presentaciones en PDF, el extractor detecta los títulos y temas de cada diapositiva en la primera línea de cada página para indexar y citar con precisión (ej. `Página 15 (Clasificación de los FMS)`).
