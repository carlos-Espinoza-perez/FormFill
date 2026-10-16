import httpx
import os
from dotenv import load_dotenv

load_dotenv("a:/FormFill/backend/.env")

SUPABASE_URL = os.environ["SUPABASE_URL"]
SUPABASE_ANON_KEY = os.environ["SUPABASE_ANON_KEY"]

# Login via supabase auth REST
login_res = httpx.post(
    f"{SUPABASE_URL}/auth/v1/token?grant_type=password",
    headers={"apikey": SUPABASE_ANON_KEY, "Content-Type": "application/json"},
    json={"email": "cpespinoza044@gmail.com", "password": "Car20Esp20"},
    timeout=15.0
)
login_res.raise_for_status()
token = login_res.json()["access_token"]
print("Logged in successfully. User UID:", login_res.json()["user"]["id"])

# Find the folder ID
folders_res = httpx.get(
    "http://localhost:8000/folders",
    headers={"Authorization": f"Bearer {token}"},
    timeout=15.0
)
folders = folders_res.json()
print("Folders found:", [f["name"] for f in folders])
folder_id = folders[0]["id"]
print("Using folder:", folder_id, folders[0]["name"])

# Test Chat endpoint
question = "¿Qué es la Manufactura Integrada por Computadora (CIM) y cuáles son sus componentes principales según las diapositivas?"
print(f"\nPreguntando: {question}\n")

chat_res = httpx.post(
    f"http://localhost:8000/folders/{folder_id}/chat",
    headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
    json={
        "messages": [
            {"role": "user", "content": question}
        ]
    },
    timeout=60.0
)
print("Chat status:", chat_res.status_code)
if chat_res.status_code == 200:
    data = chat_res.json()
    print("\n--- RESPUESTA ---")
    print(data["reply"])
    print("\n--- FUENTES CITADAS ---")
    for s in data["sources"]:
        print(f"- {s['document_title']} ({s['location']})")
else:
    print("Error:", chat_res.text)
