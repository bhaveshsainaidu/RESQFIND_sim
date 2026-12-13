"""Vercel Serverless ASGI entrypoint for the RESQFIND FastAPI backend."""
import traceback

try:
    from ._engine import app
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
