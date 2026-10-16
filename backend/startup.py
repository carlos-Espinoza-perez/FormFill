import os
import sys

dir_path = os.path.dirname(os.path.abspath(__file__))
if dir_path not in sys.path:
    sys.path.insert(0, dir_path)

cwd = os.getcwd()
if cwd not in sys.path:
    sys.path.insert(0, cwd)

wwwroot = "/home/site/wwwroot"
if os.path.exists(wwwroot) and wwwroot not in sys.path:
    sys.path.insert(0, wwwroot)

print(f"[FormFill Startup] dir_path={dir_path}, cwd={cwd}")
if os.path.exists(dir_path):
    print(f"[FormFill Startup] dir_path entries: {os.listdir(dir_path)}")

from app.main import app
import uvicorn

if __name__ == "__main__":
    port = int(os.environ.get("PORT", os.environ.get("WEBSITES_PORT", 8000)))
    print(f"[FormFill Startup] Starting uvicorn on port {port}...")
    uvicorn.run(app, host="0.0.0.0", port=port)
