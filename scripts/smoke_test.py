#!/usr/bin/env python3
"""
FormFill AI - Script de prueba de humo (Smoke Test E2E)
Verifica el flujo completo de la API contra un backend en ejecución:
1. Crea una carpeta temática.
2. Sube los documentos de prueba (PPTX y PDF) de docs/sample/.
3. Sondea hasta que su estado sea 'ready'.
4. Crea un token de API para la extensión.
5. Llama a /ext/answer con docs/sample/sample_request.json.
6. Muestra las respuestas obtenidas, confianza y fuentes asignadas.
"""

import json
import os
import sys
import time
import httpx

API_BASE = os.getenv("API_BASE_URL", "http://localhost:8000")
JWT_TOKEN = os.getenv("TEST_JWT_TOKEN", "")

def print_step(msg: str):
    print(f"\n[PASO] {msg}")

def main():
    print("=" * 65)
    print("FormFill AI - Smoke Test End-to-End")
    print(f"Backend objetivo: {API_BASE}")
    print("=" * 65)

    if not JWT_TOKEN:
        print("\n[AVISO] Variable TEST_JWT_TOKEN no configurada.")
        print("Para ejecutar este script contra el backend en producción o local con Supabase Auth:")
        print("  set TEST_JWT_TOKEN=<tu_jwt_de_supabase>")
        print("  python scripts/smoke_test.py\n")

    client = httpx.Client(base_url=API_BASE, timeout=60.0)

    # 1. Health check
    print_step("1. Verificando /health...")
    try:
        r = client.get("/health")
        if r.status_code != 200:
            print(f"[ERROR] /health respondió con status {r.status_code}: {r.text}")
            sys.exit(1)
        print("   -> /health OK: ", r.json())
    except Exception as e:
        print(f"[ERROR] No se pudo conectar al backend: {e}")
        print("Asegúrate de haber arrancado el backend con: uvicorn app.main:app --reload")
        sys.exit(1)

    if not JWT_TOKEN:
        print("\n[INFO] Health check exitoso. Para el flujo completo E2E proporciona TEST_JWT_TOKEN.")
        sys.exit(0)

    headers = {"Authorization": f"Bearer {JWT_TOKEN}"}

    # 2. Crear carpeta de prueba
    print_step("2. Creando carpeta de prueba 'Smoke Test AI'...")
    folder_res = client.post("/folders", headers=headers, json={"name": f"Smoke Test {int(time.time())}"})
    if folder_res.status_code not in (200, 201):
        print(f"[ERROR] Creación de carpeta falló: {folder_res.status_code} {folder_res.text}")
        sys.exit(1)
    folder = folder_res.json()
    folder_id = folder["id"]
    print(f"   -> Carpeta creada con ID: {folder_id}")

    # 3. Subir documentos de prueba
    pptx_path = os.path.join("docs", "sample", "curso_ia.pptx")
    pdf_path = os.path.join("docs", "sample", "guia_estudio.pdf")

    if not os.path.exists(pptx_path) or not os.path.exists(pdf_path):
        print("[ERROR] Archivos de ejemplo no encontrados en docs/sample/")
        sys.exit(1)

    print_step("3. Subiendo curso_ia.pptx y guia_estudio.pdf...")
    with open(pptx_path, "rb") as f1, open(pdf_path, "rb") as f2:
        files = [
            ("files", ("curso_ia.pptx", f1, "application/vnd.openxmlformats-officedocument.presentationml.presentation")),
            ("files", ("guia_estudio.pdf", f2, "application/pdf")),
        ]
        up_res = client.post(f"/folders/{folder_id}/documents", headers=headers, files=files)
        if up_res.status_code not in (200, 201):
            print(f"[ERROR] Subida falló: {up_res.status_code} {up_res.text}")
            sys.exit(1)
        print("   -> Documentos subidos. En espera de procesamiento en segundo plano...")

    # 4. Sondeo de estados hasta 'ready'
    print_step("4. Esperando a que el backend termine de parsear y generar embeddings...")
    max_wait_secs = 60
    start_time = time.time()
    all_ready = False

    while time.time() - start_time < max_wait_secs:
        docs_res = client.get(f"/folders/{folder_id}/documents", headers=headers)
        docs = docs_res.json()
        statuses = [d["status"] for d in docs]
        print(f"   Estado actual: {statuses}")

        if any(s == "error" for s in statuses):
            print(f"[ERROR] Uno de los documentos falló en el procesamiento: {docs}")
            sys.exit(1)

        if all(s == "ready" for s in statuses):
            all_ready = True
            break

        time.sleep(3)

    if not all_ready:
        print("[ERROR] Tiempo de espera agotado antes de que los documentos estuvieran listos.")
        sys.exit(1)

    print("   -> ¡Todos los documentos procesados y listos!")

    # 5. Crear token de API
    print_step("5. Generando token de API para la extensión...")
    tok_res = client.post("/tokens", headers=headers, json={"name": "Smoke Test Token"})
    if tok_res.status_code not in (200, 201):
        print(f"[ERROR] Generación de token falló: {tok_res.text}")
        sys.exit(1)
    token_data = tok_res.json()
    api_token = token_data["token"]
    print(f"   -> Token generado: {api_token[:12]}...")

    # 6. Consultar /ext/folders
    print_step("6. Probando endpoint de extensión GET /ext/folders...")
    ext_headers = {"Authorization": f"Bearer {api_token}"}
    ext_f_res = client.get("/ext/folders", headers=ext_headers)
    print(f"   -> Carpetas disponibles para la extensión: {ext_f_res.json()}")

    # 7. Responder preguntas con /ext/answer
    print_step("7. Probando generación de respuestas POST /ext/answer con RAG...")
    req_path = os.path.join("docs", "sample", "sample_request.json")
    with open(req_path, "r", encoding="utf-8") as f:
        sample_request = json.load(f)

    sample_request["folder_id"] = folder_id
    ans_res = client.post("/ext/answer", headers=ext_headers, json=sample_request)

    if ans_res.status_code != 200:
        print(f"[ERROR] /ext/answer falló con {ans_res.status_code}: {ans_res.text}")
        sys.exit(1)

    answers = ans_res.json().get("answers", [])
    print("\n" + "=" * 65)
    print("RESULTADO DE RESPUESTAS OBTENIDAS:")
    print("=" * 65)
    for a in answers:
        sources_str = ", ".join([f"{s['document']} ({s['label']})" for s in a.get("sources", [])]) or a.get("note") or "Sin fuentes"
        print(f"- Pregunta ID: {a['question_id']}")
        print(f"  Valor: {a['value']}")
        print(f"  Confianza: {a['confidence'] * 100:.0f}%")
        print(f"  Fuente: {sources_str}\n")

    print("=" * 65)
    print("¡SMOKE TEST COMPLETADO CON ÉXITO!")
    print("=" * 65)

if __name__ == "__main__":
    main()
