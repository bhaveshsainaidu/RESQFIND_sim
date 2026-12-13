#!/usr/bin/env python3
"""
Canonical local backend entrypoint & re-export of api._engine.

Keeps local scripts (`scripts/start.bat`, `uvicorn app.main:app`, `pytest`)
mapped cleanly to the single simulation engine stored inside `api/_engine.py`
for unified local, Render, and Vercel serverless execution.
"""
import os
import sys
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

if __name__ == "__main__":
    import uvicorn
    import api._engine as _engine

    host = os.getenv("HOST", "127.0.0.1")
    port = int(os.getenv("PORT", "8000"))
    uvicorn.run(_engine.app, host=host, port=port)
else:
    import api._engine as _engine

    sys.modules[__name__] = _engine
