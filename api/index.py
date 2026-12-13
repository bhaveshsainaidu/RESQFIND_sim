"""Vercel Serverless ASGI entrypoint for the RESQFIND FastAPI backend."""
import sys
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT_DIR / "backend" / "app"))

from main import app  # noqa: E402, F401
