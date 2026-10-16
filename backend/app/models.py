from datetime import datetime
from typing import Literal
from pydantic import BaseModel, Field

# Errores estandarizados
class ErrorDetail(BaseModel):
    code: str
    message: str

class ErrorResponse(BaseModel):
    error: ErrorDetail

# Carpetas
class FolderCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=100)

class FolderUpdate(BaseModel):
    name: str = Field(..., min_length=1, max_length=100)

class FolderResponse(BaseModel):
    id: str
    name: str
    created_at: datetime

# Documentos
DocumentStatus = Literal["pending", "processing", "ready", "error"]

class DocumentResponse(BaseModel):
    id: str
    folder_id: str
    filename: str
    mime_type: str
    size_bytes: int
    status: DocumentStatus
    error_message: str | None = None
    unit_count: int | None = None
    created_at: datetime

# Perfil
class ProfileField(BaseModel):
    key: str = Field(..., min_length=1, max_length=100)
    value: str = Field(..., max_length=2000)

class ProfileUpdateRequest(BaseModel):
    fields: list[ProfileField]

# Tokens de API
class TokenCreateRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=100)

class TokenCreateResponse(BaseModel):
    id: str
    name: str
    token: str

class TokenListItem(BaseModel):
    id: str
    name: str
    created_at: datetime
    last_used_at: datetime | None = None
    revoked_at: datetime | None = None

# Extension Endpoints
QuestionType = Literal[
    "short_text",
    "paragraph",
    "multiple_choice",
    "checkboxes",
    "dropdown",
    "linear_scale",
    "date",
    "time",
    "grid_single",
    "grid_multi",
    "file_upload",
    "unknown",
]

class ScaleConfig(BaseModel):
    min: int
    max: int
    min_label: str | None = None
    max_label: str | None = None

class GridConfig(BaseModel):
    rows: list[str]
    columns: list[str]

class Question(BaseModel):
    id: str
    type: QuestionType
    title: str
    description: str | None = None
    required: bool = False
    options: list[str] | None = None
    has_other_option: bool | None = None
    scale: ScaleConfig | None = None
    grid: GridConfig | None = None

class AnswerRequest(BaseModel):
    folder_id: str
    form_title: str
    questions: list[Question]

class SourceRef(BaseModel):
    document: str
    label: str

# AnswerValue puede ser string, lista de strings, dict para cuadrículas o None
AnswerValue = str | list[str] | dict[str, str | list[str]] | None

class Answer(BaseModel):
    question_id: str
    value: AnswerValue = None
    confidence: float = Field(default=0.0, ge=0.0, le=1.0)
    sources: list[SourceRef] = Field(default_factory=list)
    note: str | None = None

class AnswerResponse(BaseModel):
    answers: list[Answer]

class FolderSummary(BaseModel):
    id: str
    name: str
    ready_documents: int

# Chatbot para consultas sobre documentos
class ChatMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str

class ChatRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=2000)
    history: list[ChatMessage] = Field(default_factory=list)

class ChatResponse(BaseModel):
    reply: str
    sources: list[SourceRef] = Field(default_factory=list)

class ExtensionLoginRequest(BaseModel):
    email: str
    password: str

class ExtensionLoginResponse(BaseModel):
    token: str
    user_id: str
    user_email: str
    folders: list[FolderSummary]
