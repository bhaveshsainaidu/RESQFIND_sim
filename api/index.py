"""Vercel Serverless ASGI entrypoint for the RESQFIND FastAPI backend."""
import importlib
import sys
import traceback
from pathlib import Path

_API_DIR = Path(__file__).resolve().parent
_ROOT_DIR = _API_DIR.parent
for _p in (str(_ROOT_DIR), str(_API_DIR)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

try:
    if __package__:
        from ._engine import app
    else:
        # Vercel vc__handler loads api/index.py without package context (__package__ is None/empty)
        try:
            _engine = importlib.import_module("api._engine")
        except ImportError:
            _engine = importlib.import_module("_engine")
        app = _engine.app
except Exception as exc:  # pragma: no cover - diagnostic fallback for cloud cold-starts
    from fastapi import FastAPI
    from fastapi.responses import JSONResponse

    _err = str(exc)
    _tb = traceback.format_exc()
    app = FastAPI()

    @app.api_route("/{full_path:path}", methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"])
    async def _startup_diagnostic(full_path: str = ""):
        return JSONResponse(
            status_code=500,
            content={
                "status": "error",
                "detail": f"Backend import failed: {_err}",
                "trace": _tb,
            },
        )
