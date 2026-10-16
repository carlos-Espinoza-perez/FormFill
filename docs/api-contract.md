# Contrato de API

Backend (Pydantic) y web/extensión (TypeScript) deben reflejar este contrato sin diferencias.

## Autenticación

- **Endpoints web**: header `Authorization: Bearer <JWT de Supabase>`. El backend valida la firma con `SUPABASE_JWT_SECRET` y exige que `sub == OWNER_USER_ID`.
- **Endpoints `/ext/*`**: header `Authorization: Bearer <token de API>`. El backend calcula SHA-256 del token, lo busca en `api_tokens` con `revoked_at is null`, actualiza `last_used_at` y obtiene `user_id`.
- Formato del token: prefijo `ffa_` más 32 bytes aleatorios en base64 url-safe. Se muestra una sola vez al crearlo y se guarda solo el hash.

## Endpoints web (JWT)

```
GET    /health                                  sin auth
GET    /folders
POST   /folders                  { name }
PATCH  /folders/{id}             { name }
DELETE /folders/{id}                            borra documentos, chunks y archivos de Storage
GET    /folders/{id}/documents
POST   /folders/{id}/documents                  multipart, campo "files" (uno o varios)
DELETE /documents/{id}
POST   /documents/{id}/reprocess
GET    /profile                                 lista de { key, value }
PUT    /profile                  { fields: [{ key, value }] }   reemplaza todo el conjunto
GET    /tokens                                  { id, name, created_at, last_used_at, revoked_at }
POST   /tokens                   { name }       responde { id, name, token }  (token en claro solo aquí)
DELETE /tokens/{id}                             marca revoked_at
```

## Endpoints de la extensión (token de API)

```
GET  /ext/folders                               [{ id, name, ready_documents }]
POST /ext/answer
```

`POST /ext/answer`, petición:

```ts
type QuestionType =
  | 'short_text' | 'paragraph' | 'multiple_choice' | 'checkboxes' | 'dropdown'
  | 'linear_scale' | 'date' | 'time' | 'grid_single' | 'grid_multi'
  | 'file_upload' | 'unknown';

interface Question {
  id: string;                 // estable dentro de la página, generado por el parser
  type: QuestionType;
  title: string;
  description?: string;
  required: boolean;
  options?: string[];         // choice, checkboxes, dropdown
  has_other_option?: boolean;
  scale?: { min: number; max: number; min_label?: string; max_label?: string };
  grid?: { rows: string[]; columns: string[] };
}

interface AnswerRequest {
  folder_id: string;
  form_title: string;
  questions: Question[];      // máximo MAX_QUESTIONS_PER_REQUEST
}
```

Respuesta:

```ts
type AnswerValue =
  | string                          // short_text, paragraph, multiple_choice, dropdown, linear_scale ("3"), date "YYYY-MM-DD", time "HH:MM"
  | string[]                        // checkboxes
  | Record<string, string | string[]>  // grids: fila -> columna (grid_single) o columnas (grid_multi)
  | null;                           // sin respaldo suficiente

interface Answer {
  question_id: string;
  value: AnswerValue;
  confidence: number;               // 0 a 1
  sources: { document: string; label: string }[];   // ej. { document: "Tema3.pptx", label: "Diapositiva 12" }
  note?: string;                    // motivo breve cuando value es null o la confianza es baja
}

interface AnswerResponse { answers: Answer[] }
```

## Errores

Formato JSON de error:
```json
{
  "error": {
    "code": "string",
    "message": "Mensaje en español"
  }
}
```
Códigos HTTP: 401, 403, 404, 413, 422, 429, 500, 502.
