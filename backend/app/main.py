from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from app.config import load_settings
from app.routers import folders, tokens, profile, ext, documents, tutor

settings = load_settings()

app = FastAPI(
    title="FormFill AI API",
    description="Backend para autocompletar formularios de Google Forms usando RAG y OpenAI.",
    version="1.0.0",
)

# CORS: Permite web de gestión, extensiones de navegador y Google Forms
origins = [o.strip() for o in settings.WEB_ORIGIN.split(",") if o.strip()]

app.add_middleware(
    CORSMiddleware,
    allow_origins=origins if origins else ["*"],
    allow_origin_regex=r".*",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.exception_handler(HTTPException)
async def custom_http_exception_handler(_request: Request, exc: HTTPException):
    detail = exc.detail
    if isinstance(detail, dict) and "error" in detail:
        return JSONResponse(status_code=exc.status_code, content=detail)

    return JSONResponse(
        status_code=exc.status_code,
        content={
            "error": {
                "code": f"HTTP_{exc.status_code}",
                "message": str(detail),
            }
        },
    )

@app.get("/", tags=["Health"])
@app.get("/health", tags=["Health"])
async def health_check():
    return {"status": "ok", "service": "FormFill AI Backend"}

# Registrar routers
app.include_router(folders.router)
app.include_router(documents.router)
app.include_router(tokens.router)
app.include_router(profile.router)
app.include_router(ext.router)
app.include_router(tutor.router)
