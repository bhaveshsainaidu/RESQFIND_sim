#!/usr/bin/env python3
"""
RESQFIND Simulation Backend - Main Application

Core simulation engine for the RESQFIND disaster-response system.
Manages virtual devices, network topology, communication routing,
encrypted packet simulation, GPS acquisition, and incident persistence.
"""

import asyncio
import base64
import io
import json
import math
import os
import random
import sqlite3
import struct
import tempfile
import time
import uuid
import zlib
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any, Dict, List, Optional, Set, Tuple
from urllib.parse import parse_qsl, unquote, urlencode, urlsplit

from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from fastapi import FastAPI, Request, WebSocket, WebSocketDisconnect, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
try:
    from PIL import Image, ImageDraw
except ImportError:
    Image = None
    ImageDraw = None
from pydantic import AliasChoices, BaseModel, Field

# ---------------------------------------------------------------------------
# Simulation configuration
# ---------------------------------------------------------------------------

DEFAULT_SIMULATION_CONFIG = {
    "communication_radius": 3000,  # metres (3 km Digi XBee-PRO DigiMesh range)
    "gps_acquisition_delay": 0.15,  # seconds (fast demo acquisition)
    "default_battery_percentage": 100,
    "max_retries": 8,
    "retry_interval": 0.4,  # seconds
    "packet_loss_probability": 0.0,  # zero random drops by default for reliable demo
    "transmission_delay": 0.08,  # 80ms per hop for millisecond-fast seamless routing
    "enable_encryption": True,
    "enable_route_recalculation": True,
    "default_scene_radius": 6500,  # metres
}

# ---------------------------------------------------------------------------
# FastAPI application
# ---------------------------------------------------------------------------

app = FastAPI(
    title="RESQFIND Simulation Backend",
    description="Disaster-response communication simulation backend",
    version="0.1.0",
    redirect_slashes=False,
)

_raw_origins = os.getenv(
    "CORS_ORIGINS",
    "http://localhost:5173,http://127.0.0.1:5173,http://localhost:8000,http://127.0.0.1:8000",
)
ALLOWED_ORIGINS = [o.strip() for o in _raw_origins.split(",") if o.strip()]
for _env_host in ("VERCEL_URL", "VERCEL_BRANCH_URL", "VERCEL_PROJECT_PRODUCTION_URL", "RENDER_EXTERNAL_URL"):
    _val = os.getenv(_env_host, "").strip()
    if _val:
        _origin = _val if _val.startswith(("http://", "https://")) else f"https://{_val}"
        if _origin not in ALLOWED_ORIGINS:
            ALLOWED_ORIGINS.append(_origin)

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=False,
    allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "Authorization", "X-API-Key"],
)

RESQFIND_API_KEY = os.getenv("RESQFIND_API_KEY", "").strip()
STATE_LOCK = asyncio.Lock()

# ---------------------------------------------------------------------------
# SQLite database setup (supports writable local path + /tmp fallback on Vercel)
# ---------------------------------------------------------------------------

IS_SERVERLESS = bool(os.getenv("VERCEL") or os.getenv("AWS_LAMBDA_FUNCTION_NAME"))
REPO_ROOT = Path(__file__).resolve().parent.parent
_LOCAL_DB = REPO_ROOT / "database" / "resqfind.db"
_TMP_DB = Path(tempfile.gettempdir()) / "resqfind.db"

if IS_SERVERLESS:
    DATABASE_PATH = _TMP_DB
else:
    try:
        _LOCAL_DB.parent.mkdir(parents=True, exist_ok=True)
        _probe = sqlite3.connect(str(_LOCAL_DB), timeout=5.0)
        _probe.execute("CREATE TABLE IF NOT EXISTS _write_probe (id INTEGER)")
        _probe.execute("DROP TABLE IF EXISTS _write_probe")
        _probe.commit()
        _probe.close()
        DATABASE_PATH = _LOCAL_DB
    except Exception:
        DATABASE_PATH = _TMP_DB


async def ensure_initialized():
    """Ensure database, simulation topology & persisted DB incidents are ready on cold starts."""
    async with STATE_LOCK:
        _safe_init_db()
        if simulation_state["base_station"] is None:
            simulation_state["base_station"] = BaseStation()
        if not simulation_state["devices"]:
            await _apply_scenario(
                simulation_state.get("scenario_id") or "kerry_flood",
                clear_incidents=False,
            )
            _restore_persisted_incidents_from_db()


@app.middleware("http")
async def _cold_start_guard(request: Request, call_next):
    """Guarantee simulation topology exists on cold start and enforce optional write key."""
    if RESQFIND_API_KEY and request.method in ("POST", "PUT", "DELETE") and request.url.path.startswith("/api/"):
        supplied = request.headers.get("X-API-Key", "").strip()
        if not supplied:
            auth = request.headers.get("Authorization", "")
            if auth.lower().startswith("bearer "):
                supplied = auth[7:].strip()
        if supplied != RESQFIND_API_KEY:
            return JSONResponse(status_code=401, content={"detail": "Invalid or missing API key"})

    await ensure_initialized()
    return await call_next(request)


class _VercelPathBridgeMiddleware:
    """
    Pure-ASGI outer scope normalizer for Vercel serverless rewrites/mounts.

    Handles all three ways Vercel forwards API calls into api/index.py:
      1) Standard full path (/api/health) — path not in placeholder set
      2) Explicit capture pass-through (/api/index.py?__api_path=health)
      3) Prefix-stripped or header-annotated invocations (/health, x-forwarded-uri, x-now-route-matches)
      4) Vercel destination-path-only (scope path = /api/index.py without __api_path)
    """

    _PLACEHOLDER_PATHS = {"/api/index.py", "/api/index", "/index.py", "/api", "/api/", "/", ""}
    _PASSTHROUGH_PREFIXES = ("/api/", "/assets/", "/components/")
    _ROOT_DOCS = {"/", "/docs", "/redoc", "/openapi.json", "/docs/oauth2-redirect"}

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope.get("type") not in ("http", "websocket"):
            return await self.app(scope, receive, send)

        orig_path = scope.get("path", "") or "/"
        qs_bytes = scope.get("query_string", b"") or b""
        pairs = parse_qsl(qs_bytes.decode("latin1"), keep_blank_values=True)

        captured_api_path = None
        cleaned_pairs = []
        for k, v in pairs:
            if k == "__api_path":
                captured_api_path = unquote(v).strip("/")
            else:
                cleaned_pairs.append((k, v))

        resolved_path = orig_path

        # Branch 1: __api_path present in query string — use it to reconstruct /api/subpath
        if captured_api_path is not None and captured_api_path not in ("index.py", "index", "$1"):
            if captured_api_path == "api" or captured_api_path.startswith("api/"):
                resolved_path = f"/{captured_api_path}"
            elif captured_api_path:
                resolved_path = f"/api/{captured_api_path}"
            else:
                resolved_path = "/api"

        # Branch 2: orig_path is a placeholder (e.g., Vercel set scope path to /api/index.py)
        #   and __api_path was not actionable — try headers as fallback
        elif orig_path in self._PLACEHOLDER_PATHS:
            headers = {
                k.decode("latin1").lower(): v.decode("latin1")
                for k, v in (scope.get("headers") or [])
            }

            # Header fallbacks in order of reliability
            header_source = None
            for hname in ("x-vercel-original-url", "x-forwarded-uri", "x-original-uri", "x-rewrite-url", "x-invoke-path"):
                raw_hval = headers.get(hname, "").strip()
                hval = urlsplit(raw_hval).path.strip() if raw_hval else ""
                if hval and hval not in self._PLACEHOLDER_PATHS:
                    header_source = hval
                    break

            # If no header fallback, try x-now-route-matches query parameter
            if header_source is None:
                route_matches = headers.get("x-now-route-matches", "")
                if route_matches:
                    for mk, mv in parse_qsl(route_matches, keep_blank_values=True):
                        if mk in ("1", "path", "0") and mv and mv not in ("index.py", "index"):
                            clean_mv = unquote(mv).lstrip("/")
                            header_source = clean_mv if clean_mv.startswith("api/") else f"/api/{clean_mv}"
                            if not header_source.startswith("/"):
                                header_source = f"/{header_source}"

            # Use header source to reconstruct the path
            if header_source is not None:
                resolved_path = header_source

        # Branch 3: Neither __api_path nor headers — resolved_path stays as orig_path
        else:
            resolved_path = orig_path

        # Universal prepend for prefix-stripped HTTP paths (never touch WebSocket /ws)
        if (
            scope.get("type") == "http"
            and resolved_path not in self._ROOT_DOCS
            and not resolved_path.startswith(self._PASSTHROUGH_PREFIXES)
            and resolved_path != "/api"
        ):
            resolved_path = f"/api{resolved_path}" if resolved_path.startswith("/") else f"/api/{resolved_path}"

        new_qs = urlencode(cleaned_pairs).encode("latin1")
        if resolved_path != orig_path or new_qs != qs_bytes or scope.get("root_path"):
            scope = dict(scope)
            scope["path"] = resolved_path
            scope["raw_path"] = resolved_path.encode("utf-8")
            scope["root_path"] = ""
            scope["query_string"] = new_qs

        return await self.app(scope, receive, send)


app.add_middleware(_VercelPathBridgeMiddleware)


def get_db():
    """Get a new SQLite connection with generous busy timeout for concurrent SOS bursts."""
    conn = sqlite3.connect(str(DATABASE_PATH), timeout=15.0, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    return conn


def init_db():
    """Initialize the database with required tables."""
    conn = get_db()
    cur = conn.cursor()

    # Registered devices
    cur.execute(
        """
        CREATE TABLE IF NOT EXISTS devices (
            id TEXT PRIMARY KEY,
            type TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'online',
            battery_percentage INTEGER NOT NULL DEFAULT 100,
            position_x REAL,
            position_y REAL,
            position_z REAL,
            last_seen REAL NOT NULL DEFAULT (strftime('%s', 'now')),
            is_sleeping INTEGER NOT NULL DEFAULT 0,
            is_powered_off INTEGER NOT NULL DEFAULT 0,
            device_id TEXT UNIQUE,
            created_at REAL NOT NULL DEFAULT (strftime('%s', 'now'))
        )
        """
    )

    # Relay nodes
    cur.execute(
        """
        CREATE TABLE IF NOT EXISTS relay_nodes (
            id TEXT PRIMARY KEY,
            device_id TEXT,
            status TEXT NOT NULL DEFAULT 'online',
            battery_percentage INTEGER NOT NULL DEFAULT 100,
            position_x REAL,
            position_y REAL,
            position_z REAL,
            last_seen REAL NOT NULL DEFAULT (strftime('%s', 'now')),
            is_sleeping INTEGER NOT NULL DEFAULT 0,
            is_powered_off INTEGER NOT NULL DEFAULT 0,
            FOREIGN KEY (device_id) REFERENCES devices(id)
        )
        """
    )

    # Emergency incidents
    cur.execute(
        """
        CREATE TABLE IF NOT EXISTS incidents (
            id TEXT PRIMARY KEY,
            incident_id TEXT UNIQUE NOT NULL,
            device_id TEXT NOT NULL,
            base_station_id TEXT,
            status TEXT NOT NULL DEFAULT 'NEW',
            latitude REAL,
            longitude REAL,
            gps_status TEXT NOT NULL DEFAULT 'ACQUIRING',
            battery_percentage_at_incident INTEGER,
            encrypted_payload TEXT,
            authentication_tag TEXT,
            message_id TEXT NOT NULL,
            sequence_number INTEGER NOT NULL,
            route_taken TEXT,
            hops INTEGER NOT NULL DEFAULT 0,
            activation_time REAL NOT NULL DEFAULT (strftime('%s', 'now')),
            acknowledged_time REAL,
            recorded_time REAL,
            acknowledgement_received INTEGER NOT NULL DEFAULT 0,
            rescue_team_id TEXT,
            created_at REAL NOT NULL DEFAULT (strftime('%s', 'now'))
        )
        """
    )
    # Safe column migration for existing SQLite databases
    cur.execute("PRAGMA table_info(incidents)")
    existing_cols = {row[1] for row in cur.fetchall()}
    if "rescue_team_id" not in existing_cols:
        cur.execute("ALTER TABLE incidents ADD COLUMN rescue_team_id TEXT")

    # Message packets
    cur.execute(
        """
        CREATE TABLE IF NOT EXISTS messages (
            id TEXT PRIMARY KEY,
            message_id TEXT NOT NULL,
            incident_id TEXT,
            device_id TEXT NOT NULL,
            sender_id TEXT NOT NULL,
            recipient_id TEXT,
            payload_encrypted TEXT,
            payload_nonce TEXT,
            payload_auth_tag TEXT,
            routing_metadata TEXT,
            status TEXT NOT NULL DEFAULT 'CREATED',
            hop_count INTEGER NOT NULL DEFAULT 0,
            current_hop INTEGER,
            transmission_time REAL,
            delivery_time REAL,
            lost INTEGER NOT NULL DEFAULT 0,
            created_at REAL NOT NULL DEFAULT (strftime('%s', 'now'))
        )
        """
    )

    # Security events
    cur.execute(
        """
        CREATE TABLE IF NOT EXISTS security_events (
            id TEXT PRIMARY KEY,
            event_type TEXT NOT NULL,
            message_id TEXT,
            device_id TEXT,
            details TEXT,
            detected_at REAL NOT NULL DEFAULT (strftime('%s', 'now'))
        )
        """
    )

    # Simulation scenarios
    cur.execute(
        """
        CREATE TABLE IF NOT EXISTS scenarios (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            description TEXT,
            base_station_position TEXT,
            survivor_positions TEXT,
            relay_positions TEXT,
            communication_radius REAL,
            created_at REAL NOT NULL DEFAULT (strftime('%s', 'now'))
        )
        """
    )

    # Incident acknowledgements (for return path tracking)
    cur.execute(
        """
        CREATE TABLE IF NOT EXISTS incident_acknowledgements (
            id TEXT PRIMARY KEY,
            incident_id TEXT NOT NULL,
            device_id TEXT NOT NULL,
            acknowledged_by TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'PENDING',
            delivered_at REAL,
            created_at REAL NOT NULL DEFAULT (strftime('%s', 'now'))
        )
        """
    )

    # Radio links
    cur.execute(
        """
        CREATE TABLE IF NOT EXISTS links (
            id TEXT PRIMARY KEY,
            sender_id TEXT NOT NULL,
            receiver_id TEXT NOT NULL,
            distance REAL NOT NULL DEFAULT 0.0,
            range REAL NOT NULL DEFAULT 500.0,
            quality REAL NOT NULL DEFAULT 1.0,
            available INTEGER NOT NULL DEFAULT 1,
            status TEXT NOT NULL DEFAULT 'ACTIVE'
        )
        """
    )

    conn.commit()
    conn.close()


_DB_INITIALIZED = False


def _safe_init_db():
    global _DB_INITIALIZED
    if _DB_INITIALIZED:
        return
    try:
        init_db()
        _DB_INITIALIZED = True
    except Exception:
        pass


_safe_init_db()

# ---------------------------------------------------------------------------
# Simulation data models (Pydantic)
# ---------------------------------------------------------------------------


class GPSFix(BaseModel):
    latitude: float = Field(default=0.0, ge=-90.0, le=90.0)
    longitude: float = Field(default=0.0, ge=-180.0, le=180.0)
    accuracy: float = Field(default=10.0, ge=0.0)
    status: str = Field(default="ACQUIRING", pattern="^(ACQUIRING|FIX_ACQUIRED|UNLOCKED)$")


class BatteryState(BaseModel):
    percentage: int = Field(default=100, ge=0, le=100)
    charging: bool = Field(default=False)
    low_power_mode: bool = Field(default=False)


class Position3D(BaseModel):
    x: float = 0.0
    y: float = 0.0
    z: float = 0.0

    def distance_to(self, other: "Position3D") -> float:
        return math.sqrt(
            (self.x - other.x) ** 2
            + (self.y - other.y) ** 2
            + (self.z - other.z) ** 2
        )


class RadioLink(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    sender_id: str
    receiver_id: str
    distance: float = 0.0
    range: float = Field(default=500.0, ge=0)
    quality: float = Field(default=1.0, ge=0.0, le=1.0)  # 0.0 to 1.0
    available: bool = True
    packet_loss: float = Field(default=0.1, ge=0.0, le=1.0)
    transmission_delay: float = Field(default=0.5, ge=0)
    status: str = Field(default="ACTIVE", pattern="^(ACTIVE|FAILED|SLEEPING|UNREACHABLE)$")

    def is_within_range(self) -> bool:
        return self.distance <= self.range * self.quality


class MessagePacket(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    message_id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    sender_id: str
    recipient_id: Optional[str] = None  # None for broadcast
    recipient_type: Optional[str] = None  # "gateway", "relay", "survivor"
    payload_encrypted: str = ""
    payload_nonce: str = Field(default_factory=lambda: uuid.uuid4().hex[:16])
    payload_auth_tag: str = Field(default_factory=lambda: uuid.uuid4().hex[:16])
    routing_metadata: str = "{}"
    status: str = Field(default="CREATED", pattern="^(CREATED|ENCRYPTED|QUEUED|TRANSMITTED|RELAYED|RECEIVED_BY_GATEWAY|VALIDATED|RECORDED|LOST|REJECTED|FAILED)$")
    hop_count: int = Field(default=0, ge=0)
    current_hop: int = Field(default=0, ge=0)
    active_hop_from: Optional[str] = None
    active_hop_to: Optional[str] = None
    route_path: List[str] = Field(default_factory=list)
    buffered_at_node: Optional[str] = None
    retry_count: int = 0
    transmission_time: Optional[float] = None
    delivery_time: Optional[float] = None
    lost: bool = Field(default=False)

    def mark_encrypted(self):
        self.status = "ENCRYPTED"

    def mark_transmitted(self):
        self.status = "TRANSMITTED"
        self.transmission_time = time.time()

    def mark_relayed(self, current_hop: int):
        self.status = "RELAYED"
        self.current_hop = current_hop
        self.hop_count = (self.hop_count or 0) + 1

    def mark_received_by_gateway(self):
        self.status = "RECEIVED_BY_GATEWAY"
        self.delivery_time = time.time()

    def mark_validated(self):
        self.status = "VALIDATED"

    def mark_recorded(self):
        self.status = "RECORDED"


def _generate_demo_aes_key() -> str:
    """Generate a per-session 256-bit demonstration AES-GCM key (base64)."""
    return base64.b64encode(AESGCM.generate_key(bit_length=256)).decode("ascii")


class SurvivorDevice(BaseModel):
    id: str
    device_id: str  # Unique identifier printed on the device
    type: str = "survivor"
    status: str = "online"
    battery: BatteryState = Field(default_factory=BatteryState)
    position: Position3D = Field(default_factory=Position3D)
    gps_fix: Optional[GPSFix] = None
    is_sending_sos: bool = False
    sos_queue: List[MessagePacket] = Field(default_factory=list)
    last_sos_time: Optional[float] = None
    last_seen: float = Field(default_factory=time.time)  # Timestamp of last activity
    pending_route: Optional[str] = None  # Route ID to gateway
    encrypted_key: str = Field(default_factory=_generate_demo_aes_key)
    sequence_number: int = 0
    identity: str = Field(default_factory=lambda: f"RESQFIND-{uuid.uuid4().hex[:8]}")


class BaseStation(BaseModel):
    id: str = "BASE_STATION_GATEWAY"
    device_id: str = "GATEWAY-001"
    type: str = "base_station"
    status: str = "online"
    battery: BatteryState = Field(default_factory=BatteryState)
    position: Position3D = Field(default_factory=Position3D)
    is_online: bool = True
    encrypted_key: str = Field(default_factory=_generate_demo_aes_key)


# Reference origin for coordinate conversion (County Kerry, Ireland)
BASE_LATITUDE = 52.1400
BASE_LONGITUDE = -9.5200


def position_to_latlon(pos: Position3D) -> Tuple[float, float]:
    """Convert local metre offsets (x=East, y=North) into WGS84 lat/lon."""
    lat = BASE_LATITUDE + (pos.y / 111320.0)
    lon = BASE_LONGITUDE + (pos.x / (111320.0 * math.cos(math.radians(BASE_LATITUDE))))
    return round(lat, 6), round(lon, 6)


# ---------------------------------------------------------------------------
# Global simulation state
# ---------------------------------------------------------------------------

simulation_state = {
    "devices": {},  # id -> SurvivorDevice
    "base_station": None,  # BaseStation
    "links": {},  # link_id -> RadioLink
    "packets": {},  # packet_id -> MessagePacket
    "incidents": {},  # incident_id -> incident data
    "security_events": [],  # list of recent security events
    "seen_sequences": {},  # device_id -> last verified sequence number
    "used_nonces": set(),  # set of (device_id, nonce_hex) for replay checks
    "scenario_id": "kerry_flood",
    "clock": 0.0,
    "version": 1,
    "tx_counters": {},
    "simulation_running": False,
    "web_connections": set(),  # WebSocket connections
    "config": DEFAULT_SIMULATION_CONFIG.copy(),
}


def _dump(model: Any) -> Dict[str, Any]:
    """Serialize Pydantic v1/v2 model cleanly without deprecation warnings."""
    return model.model_dump() if hasattr(model, "model_dump") else model.dict()


def _bump_version() -> int:
    simulation_state["version"] = int(simulation_state.get("version", 0)) + 1
    return simulation_state["version"]


def _consume_radio_battery(device_id: str, force_step: bool = False):
    """Apply continuous XBee radio TX/RX energy consumption for active nodes."""
    dev = next((d for d in simulation_state["devices"].values() if d.device_id == device_id), None)
    if not dev:
        return
    counters = simulation_state.setdefault("tx_counters", {})
    counters[device_id] = counters.get(device_id, 0) + 1
    if force_step or counters[device_id] % 2 == 0:
        dev.battery.percentage = max(1, dev.battery.percentage - 1)


def _restore_persisted_incidents_from_db():
    """Recover recorded/active incidents from SQLite into memory after cold start."""
    if simulation_state["incidents"]:
        return
    try:
        conn = get_db()
        cur = conn.cursor()
        cur.execute("SELECT * FROM incidents ORDER BY activation_time ASC")
        for row in cur.fetchall():
            inc_id = row["id"]
            route_str = row["route_taken"] or ""
            route_path = [p.strip() for p in route_str.split("->") if p.strip()] if "->" in route_str else []
            simulation_state["incidents"][inc_id] = {
                "id": inc_id,
                "incident_id": row["incident_id"],
                "device_id": row["device_id"],
                "base_station_id": row["base_station_id"],
                "status": row["status"],
                "delivery_state": "RECORDED" if row["recorded_time"] else row["status"],
                "latitude": row["latitude"] or 0.0,
                "longitude": row["longitude"] or 0.0,
                "coordinates": [row["latitude"] or 0.0, row["longitude"] or 0.0],
                "gps_status": row["gps_status"],
                "battery_percentage_at_incident": row["battery_percentage_at_incident"],
                "message_id": row["message_id"],
                "packet_id": row["message_id"],
                "sequence_number": row["sequence_number"],
                "route_taken": route_str or None,
                "route_path": route_path,
                "active_hop_from": None,
                "active_hop_to": None,
                "buffered_at_node": None,
                "retry_count": 0,
                "hops": row["hops"] or 0,
                "activation_time": row["activation_time"],
                "acknowledged_time": row["acknowledged_time"],
                "recorded_time": row["recorded_time"],
                "acknowledgement_received": bool(row["acknowledgement_received"]),
                "rescue_team_id": row["rescue_team_id"] if "rescue_team_id" in row.keys() else None,
                "encryption": "AES-256-GCM",
                "auth_tag": row["authentication_tag"],
            }
            if row["sequence_number"]:
                prev = simulation_state["seen_sequences"].get(row["device_id"], 0)
                simulation_state["seen_sequences"][row["device_id"]] = max(prev, int(row["sequence_number"]))
        cur.execute("SELECT device_id, payload_nonce FROM messages WHERE payload_nonce IS NOT NULL")
        for mrow in cur.fetchall():
            simulation_state["used_nonces"].add((mrow["device_id"], mrow["payload_nonce"]))
        for dev in simulation_state["devices"].values():
            seen = simulation_state["seen_sequences"].get(dev.device_id, 0)
            if seen > dev.sequence_number:
                dev.sequence_number = seen
        conn.close()
    except Exception:
        pass


def _serialize_devices() -> Dict[str, Any]:
    return {
        "devices": {
            did: {
                "id": did,
                "device_id": dev.device_id,
                "type": dev.type,
                "status": dev.status,
                "battery": _dump(dev.battery),
                "position": _dump(dev.position),
                "is_sending_sos": dev.is_sending_sos,
                "gps_fix": _dump(dev.gps_fix) if dev.gps_fix else None,
                "last_sos_time": dev.last_sos_time,
                "sos_queue_length": len(dev.sos_queue),
            }
            for did, dev in simulation_state["devices"].items()
        },
        "base_station": _dump(simulation_state["base_station"]) if simulation_state["base_station"] else None,
    }


def _serialize_links() -> Dict[str, Any]:
    return {
        lid: {
            "id": lid,
            "sender_id": link.sender_id,
            "receiver_id": link.receiver_id,
            "distance": link.distance,
            "range": link.range,
            "quality": link.quality,
            "available": link.available,
            "status": link.status,
        }
        for lid, link in simulation_state["links"].items()
    }


def _serialize_messages() -> List[Dict[str, Any]]:
    return [
        {
            "id": pkt.id,
            "message_id": pkt.message_id,
            "sender_id": pkt.sender_id,
            "recipient_id": pkt.recipient_id,
            "status": pkt.status,
            "hop_count": pkt.hop_count,
            "active_hop_from": pkt.active_hop_from,
            "active_hop_to": pkt.active_hop_to,
            "route_path": pkt.route_path,
            "buffered_at_node": pkt.buffered_at_node,
            "retry_count": pkt.retry_count,
            "payload_nonce": pkt.payload_nonce,
            "payload_auth_tag": pkt.payload_auth_tag,
            "lost": pkt.lost,
        }
        for pkt in simulation_state["packets"].values()
    ]


# ---------------------------------------------------------------------------
# Helper functions
# ---------------------------------------------------------------------------


def haversine_distance(
    lat1: float, lon1: float, lat2: float, lon2: float
) -> float:
    """Calculate the great-circle distance between two points on Earth in metres."""
    R = 6371e3  # Earth radius in metres
    lat1_rad = math.radians(lat1)
    lat2_rad = math.radians(lat2)
    delta_lat = math.radians(lat2 - lat1)
    delta_lon = math.radians(lon2 - lon1)

    a = math.sin(delta_lat / 2) ** 2 + math.cos(lat1_rad) * math.cos(lat2_rad) * math.sin(delta_lon / 2) ** 2
    c = 2 * math.asin(math.sqrt(a))
    return R * c


def calculate_link_distance(
    pos1: Position3D, pos2: Position3D
) -> float:
    """Calculate 3D distance between two positions."""
    return pos1.distance_to(pos2)


def find_routing_path(
    network_graph: Dict[str, List[RadioLink]],
    source: str,
    target: str,
    max_hops: int = 10,
) -> Optional[List[str]]:
    """
    Find a route from source to target prioritizing direct link when in range,
    otherwise forwarding through the nearest physical peer survivors toward the gateway.
    """
    import heapq

    if source == target:
        return [source]

    # Fast check: if target (Home Base Server) is directly reachable within radius, transmit directly
    for direct_link in network_graph.get(source, []):
        nbr = direct_link.receiver_id if direct_link.sender_id == source else direct_link.sender_id
        if nbr == target:
            return [source, target]

    # Map node positions to guide multi-hop selection cleanly toward the gateway
    pos_map: Dict[str, Position3D] = {}
    bs = simulation_state.get("base_station")
    if bs:
        pos_map[bs.device_id] = bs.position
    for dev in simulation_state.get("devices", {}).values():
        pos_map[dev.device_id] = dev.position
    target_pos = pos_map.get(target, Position3D())

    visited = set()
    pq = [(0.0, source, [source], 0)]

    while pq:
        cost, current, path, hops = heapq.heappop(pq)

        if current in visited:
            continue
        visited.add(current)

        if current == target:
            return path

        if hops >= max_hops:
            continue

        # Sort outgoing links by shortest physical distance (nearest neighbor first)
        neighbors = sorted(
            network_graph.get(current, []),
            key=lambda lk: lk.distance,
        )
        for link in neighbors:
            neighbor = link.receiver_id if link.sender_id == current else link.sender_id
            if neighbor in visited:
                continue

            # Cost combines hop count + normalized link distance + progress toward target
            hop_dist_cost = link.distance / max(link.range, 1.0)
            nbr_to_target = (
                pos_map[neighbor].distance_to(target_pos) / max(link.range, 1.0)
                if neighbor in pos_map
                else 1.0
            )
            new_cost = cost + 1.0 + hop_dist_cost + 0.35 * nbr_to_target
            heapq.heappush(pq, (new_cost, neighbor, path + [neighbor], hops + 1))

    return None


# ---------------------------------------------------------------------------
# API Models (Pydantic)
# ---------------------------------------------------------------------------


class DevicePositionUpdate(BaseModel):
    device_id: Optional[str] = Field(default=None, max_length=64)
    x: float = Field(ge=-50000.0, le=50000.0)
    y: float = Field(ge=-50000.0, le=50000.0)
    z: float = Field(default=0.0, ge=-5000.0, le=5000.0)


class SOSActivation(BaseModel):
    device_id: str = Field(
        min_length=1,
        max_length=64,
        validation_alias=AliasChoices("device_id", "deviceId"),
    )
    force_immediate: bool = True  # Allow seamless concurrent/repeat SOS triggers in demo
    simulate_tamper: bool = False


class IncidentAssignRequest(BaseModel):
    rescue_team_id: str = Field(default="RESCUE-ALPHA", min_length=1, max_length=48)


class NodePowerState(BaseModel):
    node_id: str = Field(min_length=1, max_length=64)
    is_powered_on: bool
    is_sleeping: bool = False


class BaseStationControl(BaseModel):
    is_online: bool


class CommunicationRadiusUpdate(BaseModel):
    radius_metres: float = Field(ge=100.0, le=50000.0)
    apply_to_all: bool = True


# ---------------------------------------------------------------------------
# WebSocket handler
# ---------------------------------------------------------------------------


@app.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket):
    await websocket.accept()
    simulation_state["web_connections"].add(websocket)
    try:
        while True:
            # Keep connection alive, send periodic state
            await websocket.send_json(
                {
                    "type": "state_update",
                    "clock": simulation_state["clock"],
                    "device_count": len(simulation_state["devices"]),
                    "packet_count": len(simulation_state["packets"]),
                    "incident_count": len(simulation_state["incidents"]),
                }
            )
            await asyncio.sleep(2)
    except WebSocketDisconnect:
        simulation_state["web_connections"].discard(websocket)
    except Exception:
        simulation_state["web_connections"].discard(websocket)


# ---------------------------------------------------------------------------
# API Routes - Device Management
# ---------------------------------------------------------------------------


@app.post("/api/devices")
async def create_device(device_data: Dict[str, Any]):
    """Create a new survivor device or relay node."""
    device_type = device_data.get("type", "survivor")
    device_id = device_data.get("device_id", str(uuid.uuid4()))
    pos_data = device_data.get("position") or {}
    pos = Position3D(
        x=float(pos_data.get("x", 0.0)),
        y=float(pos_data.get("y", 0.0)),
        z=float(pos_data.get("z", 0.0)),
    )

    if device_type == "survivor":
        device = SurvivorDevice(id=str(uuid.uuid4()), device_id=device_id, position=pos)
        simulation_state["devices"][device.id] = device
        conn = get_db()
        cur = conn.cursor()
        cur.execute(
            """
            INSERT OR REPLACE INTO devices (id, type, status, battery_percentage, position_x, position_y, position_z, device_id, last_seen, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                device.id,
                device.type,
                device.status,
                device.battery.percentage,
                device.position.x,
                device.position.y,
                device.position.z,
                device.device_id,
                device.last_seen,
                time.time(),
            ),
        )
        conn.commit()
        conn.close()
        await _recalculate_all_links()
        return {"id": device.id, "device_id": device.device_id, "type": device.type}

    elif device_type == "relay":
        relay_id = str(uuid.uuid4())
        relay = SurvivorDevice(id=relay_id, device_id=device_id, type="relay", position=pos)
        simulation_state["devices"][relay_id] = relay
        conn = get_db()
        cur = conn.cursor()
        cur.execute(
            """
            INSERT OR REPLACE INTO devices (id, type, status, battery_percentage, position_x, position_y, position_z, device_id, last_seen, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                relay.id,
                relay.type,
                relay.status,
                relay.battery.percentage,
                relay.position.x,
                relay.position.y,
                relay.position.z,
                relay.device_id,
                relay.last_seen,
                time.time(),
            ),
        )
        cur.execute(
            """
            INSERT OR REPLACE INTO relay_nodes (id, device_id, status, battery_percentage, position_x, position_y, position_z)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (
                relay_id,
                relay_id,
                "online",
                100,
                relay.position.x,
                relay.position.y,
                relay.position.z,
            ),
        )
        conn.commit()
        conn.close()
        await _recalculate_all_links()
        return {"id": relay_id, "device_id": device_id, "type": "relay"}

    else:
        raise HTTPException(status_code=400, detail=f"Unknown device type: {device_type}")


@app.get("/api/devices")
async def list_devices():
    """List all simulation devices."""
    await ensure_initialized()
    return _serialize_devices()


@app.get("/api/devices/{device_id}")
async def get_device(device_id: str):
    """Get a specific device by its device_id."""
    for did, dev in simulation_state["devices"].items():
        if dev.device_id == device_id or did == device_id:
            return {
                "id": did,
                "device_id": dev.device_id,
                "type": dev.type,
                "status": dev.status,
                "battery": _dump(dev.battery),
                "position": _dump(dev.position),
                "is_sending_sos": dev.is_sending_sos,
                "gps_fix": _dump(dev.gps_fix) if dev.gps_fix else None,
                "last_sos_time": dev.last_sos_time,
            }
    raise HTTPException(status_code=404, detail=f"Device {device_id} not found")


@app.put("/api/devices/{device_id}/position")
async def update_device_position(
    device_id: str, position: DevicePositionUpdate
):
    """Update a device's position and recalculate mesh links."""
    await ensure_initialized()
    async with STATE_LOCK:
        for did, dev in simulation_state["devices"].items():
            if dev.device_id == device_id or did == device_id:
                dev.position = Position3D(x=position.x, y=position.y, z=position.z)
                dev.last_seen = time.time()
                if dev.gps_fix and dev.gps_fix.status == "FIX_ACQUIRED":
                    lat, lon = position_to_latlon(dev.position)
                    dev.gps_fix.latitude = lat
                    dev.gps_fix.longitude = lon
                conn = get_db()
                cur = conn.cursor()
                cur.execute(
                    """
                    UPDATE devices SET position_x = ?, position_y = ?, position_z = ?, last_seen = ? WHERE id = ?
                    """,
                    (position.x, position.y, position.z, time.time(), did),
                )
                conn.commit()
                conn.close()
                await _recalculate_all_links()
                await _flush_queued_packets()
                return {"success": True, "device_id": dev.device_id, "new_position": _dump(dev.position)}
    raise HTTPException(status_code=404, detail=f"Device {device_id} not found")


# ---------------------------------------------------------------------------
# API Routes - SOS Activation & AES-256-GCM Security
# ---------------------------------------------------------------------------


def _encrypt_payload(payload: dict, key_b64: str) -> Tuple[str, str, str]:
    """
    Encrypt payload using real AES-256-GCM authenticated encryption.
    Returns (ciphertext_b64, nonce_hex, auth_tag_hex).
    """
    key = base64.b64decode(key_b64)
    aesgcm = AESGCM(key)
    nonce = os.urandom(12)
    plaintext = json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8")
    aad = str(payload.get("device_id", "")).encode("utf-8")
    ct_and_tag = aesgcm.encrypt(nonce, plaintext, aad)
    ciphertext = ct_and_tag[:-16]
    auth_tag = ct_and_tag[-16:]
    return (
        base64.b64encode(ct_and_tag).decode("ascii"),
        nonce.hex(),
        auth_tag.hex(),
    )


def _decrypt_and_verify_payload(
    ciphertext_b64: str, nonce_hex: str, key_b64: str, device_id: str
) -> Tuple[bool, Optional[dict], Optional[str]]:
    """
    Verify AES-256-GCM authentication tag, nonce uniqueness, and sequence monotonicity.
    Returns (is_valid, decrypted_dict, failure_reason).
    """
    nonce_key = (device_id, nonce_hex)
    if nonce_key in simulation_state["used_nonces"]:
        return False, None, "replay_detected_duplicate_nonce"

    try:
        key = base64.b64decode(key_b64)
        aesgcm = AESGCM(key)
        nonce = bytes.fromhex(nonce_hex)
        ct_and_tag = base64.b64decode(ciphertext_b64)
        aad = device_id.encode("utf-8")
        plaintext = aesgcm.decrypt(nonce, ct_and_tag, aad)
        data = json.loads(plaintext.decode("utf-8"))
    except Exception as exc:
        return False, None, f"aes_gcm_authentication_failed: {exc}"

    seq = int(data.get("sequence_number", 0))
    last_seq = simulation_state["seen_sequences"].get(device_id, 0)
    if seq <= last_seq:
        return False, None, f"replay_detected_stale_sequence ({seq} <= {last_seq})"

    simulation_state["used_nonces"].add(nonce_key)
    simulation_state["seen_sequences"][device_id] = seq
    return True, data, None


async def _record_security_event(
    event_type: str, message_id: Optional[str], device_id: Optional[str], details: str
):
    """Persist and cache a security or transmission event."""
    event_id = str(uuid.uuid4())
    now = time.time()
    event = {
        "id": event_id,
        "event_type": event_type,
        "message_id": message_id,
        "device_id": device_id,
        "details": details,
        "detected_at": now,
    }
    simulation_state["security_events"].append(event)
    simulation_state["security_events"] = simulation_state["security_events"][-100:]
    conn = get_db()
    cur = conn.cursor()
    cur.execute(
        """
        INSERT INTO security_events (id, event_type, message_id, device_id, details, detected_at)
        VALUES (?, ?, ?, ?, ?, ?)
        """,
        (event_id, event_type, message_id, device_id, details, now),
    )
    conn.commit()
    conn.close()


async def _simulate_gps_acquisition(device: SurvivorDevice, incident_id: str):
    """Simulate delayed GPS fix acquisition in parallel with initial SOS transmission."""
    await asyncio.sleep(simulation_state["config"]["gps_acquisition_delay"])
    lat, lon = position_to_latlon(device.position)
    device.gps_fix = GPSFix(
        latitude=lat,
        longitude=lon,
        accuracy=4.5,
        status="FIX_ACQUIRED",
    )
    if incident_id in simulation_state["incidents"]:
        simulation_state["incidents"][incident_id]["latitude"] = lat
        simulation_state["incidents"][incident_id]["longitude"] = lon
        simulation_state["incidents"][incident_id]["coordinates"] = [lat, lon]
        simulation_state["incidents"][incident_id]["gps_status"] = "FIX_ACQUIRED"

    conn = get_db()
    cur = conn.cursor()
    cur.execute(
        """
        UPDATE incidents SET latitude = ?, longitude = ?, gps_status = 'FIX_ACQUIRED' WHERE id = ?
        """,
        (lat, lon, incident_id),
    )
    conn.commit()
    conn.close()
    await _broadcast_state()


@app.post("/api/sos/activate")
async def activate_sos(sos: SOSActivation):
    """Activate SOS on a survivor device."""
    await ensure_initialized()
    device = None
    for did, dev in simulation_state["devices"].items():
        if dev.device_id == sos.device_id or did == sos.device_id:
            device = dev
            break

    if device is None:
        raise HTTPException(status_code=404, detail=f"Device {sos.device_id} not found")

    if device.status == "powered_off":
        raise HTTPException(status_code=400, detail=f"Device {device.device_id} is powered off")

    if device.status == "sleeping":
        device.status = "online"

    if device.is_sending_sos and not sos.force_immediate:
        raise HTTPException(
            status_code=400, detail="SOS already active on this device"
        )

    device.is_sending_sos = True
    device.last_sos_time = time.time()
    device.sequence_number += 1

    gps_status = "ACQUIRING"
    latitude = 0.0
    longitude = 0.0

    if device.gps_fix and device.gps_fix.status == "FIX_ACQUIRED":
        gps_status = "FIX_ACQUIRED"
        latitude = device.gps_fix.latitude
        longitude = device.gps_fix.longitude

    payload_obj = {
        "type": "SOS",
        "device_id": device.device_id,
        "sequence_number": device.sequence_number,
        "gps_status": gps_status,
        "latitude": latitude,
        "longitude": longitude,
        "battery": device.battery.percentage,
        "timestamp": time.time(),
    }
    ciphertext_b64, nonce_hex, auth_tag_hex = _encrypt_payload(payload_obj, device.encrypted_key)

    if sos.simulate_tamper:
        raw = bytearray(base64.b64decode(ciphertext_b64))
        raw[0] ^= 0xFF
        ciphertext_b64 = base64.b64encode(bytes(raw)).decode("ascii")

    packet = MessagePacket(
        message_id=str(uuid.uuid4()),
        sender_id=device.device_id,
        recipient_id=simulation_state["base_station"].device_id,
        recipient_type="gateway",
        payload_encrypted=ciphertext_b64,
        payload_nonce=nonce_hex,
        payload_auth_tag=auth_tag_hex,
        routing_metadata=json.dumps(
            {
                "source_device": device.device_id,
                "sequence_number": device.sequence_number,
                "initial_route_attempt": True,
            }
        ),
        status="CREATED",
    )

    packet.mark_encrypted()
    packet.mark_transmitted()
    simulation_state["packets"][packet.id] = packet

    incident_id = f"INC-{uuid.uuid4().hex[:8].upper()}"
    now = time.time()

    conn = get_db()
    cur = conn.cursor()
    cur.execute(
        """
        INSERT OR REPLACE INTO messages (id, message_id, incident_id, device_id, sender_id, recipient_id, payload_encrypted, payload_nonce, payload_auth_tag, routing_metadata, status, transmission_time, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            packet.id,
            packet.message_id,
            incident_id,
            device.device_id,
            packet.sender_id,
            packet.recipient_id,
            packet.payload_encrypted,
            packet.payload_nonce,
            packet.payload_auth_tag,
            packet.routing_metadata,
            packet.status,
            packet.transmission_time,
            now,
        ),
    )

    cur.execute(
        """
        INSERT OR REPLACE INTO incidents (id, incident_id, device_id, base_station_id, status, latitude, longitude, gps_status, battery_percentage_at_incident, encrypted_payload, authentication_tag, message_id, sequence_number, activation_time, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            incident_id,
            incident_id,
            device.device_id,
            simulation_state["base_station"].device_id,
            "TRANSMITTED",
            latitude,
            longitude,
            gps_status,
            device.battery.percentage,
            packet.payload_encrypted,
            packet.payload_auth_tag,
            packet.message_id,
            device.sequence_number,
            now,
            now,
        ),
    )
    conn.commit()
    conn.close()

    simulation_state["incidents"][incident_id] = {
        "id": incident_id,
        "incident_id": incident_id,
        "device_id": device.device_id,
        "base_station_id": simulation_state["base_station"].device_id,
        "status": "TRANSMITTED",
        "delivery_state": "TRANSMITTED",
        "latitude": latitude,
        "longitude": longitude,
        "coordinates": [latitude, longitude],
        "gps_status": gps_status,
        "battery_percentage_at_incident": device.battery.percentage,
        "message_id": packet.message_id,
        "packet_id": packet.id,
        "sequence_number": device.sequence_number,
        "route_taken": None,
        "route_path": [],
        "active_hop_from": None,
        "active_hop_to": None,
        "buffered_at_node": None,
        "retry_count": 0,
        "hops": 0,
        "activation_time": now,
        "acknowledged_time": None,
        "recorded_time": None,
        "acknowledgement_received": False,
        "rescue_team_id": None,
        "encryption": "AES-256-GCM",
        "auth_tag": packet.payload_auth_tag,
    }

    device.gps_fix = GPSFix(
        latitude=latitude,
        longitude=longitude,
        status=gps_status,
    )
    _consume_radio_battery(device.device_id, force_step=True)

    if IS_SERVERLESS:
        simulation_state["config"]["transmission_delay"] = 0.02
        await _route_sos_packet(packet, device, incident_id)
        lat, lon = position_to_latlon(device.position)
        device.gps_fix = GPSFix(latitude=lat, longitude=lon, accuracy=4.5, status="FIX_ACQUIRED")
        if incident_id in simulation_state["incidents"]:
            inc = simulation_state["incidents"][incident_id]
            inc["latitude"], inc["longitude"], inc["coordinates"] = lat, lon, [lat, lon]
            inc["gps_status"] = "FIX_ACQUIRED"
    else:
        asyncio.create_task(_route_sos_packet(packet, device, incident_id))
        if gps_status != "FIX_ACQUIRED":
            asyncio.create_task(_simulate_gps_acquisition(device, incident_id))

    await _broadcast_state()

    inc_snap = simulation_state["incidents"].get(incident_id, {})
    return {
        "success": True,
        "incident_id": incident_id,
        "packet_id": packet.id,
        "message_id": packet.message_id,
        "delivery_state": inc_snap.get("delivery_state", "TRANSMITTED"),
        "gps_status": inc_snap.get("gps_status", gps_status),
        "latitude": inc_snap.get("latitude", latitude),
        "longitude": inc_snap.get("longitude", longitude),
    }


# ---------------------------------------------------------------------------
# API Routes - Network/Link Management
# ---------------------------------------------------------------------------


@app.post("/api/network/link")
async def create_link(link_data: Dict[str, Any]):
    """Create or update a radio link between two devices."""
    sender_id = link_data.get("sender_id")
    receiver_id = link_data.get("receiver_id")
    range_metres = link_data.get("range_metres", simulation_state["config"]["communication_radius"])

    # Find devices
    sender = None
    receiver = None
    for did, dev in simulation_state["devices"].items():
        if dev.device_id == sender_id:
            sender = dev
        if dev.device_id == receiver_id:
            receiver = dev

    if not sender or not receiver:
        raise HTTPException(status_code=404, detail="One or both devices not found")

    # Calculate distance
    distance = calculate_link_distance(sender.position, receiver.position)

    # Create link
    link_id = str(uuid.uuid4())
    link = RadioLink(
        id=link_id,
        sender_id=sender_id,
        receiver_id=receiver_id,
        distance=distance,
        range=range_metres,
        quality=1.0 if distance <= range_metres else 0.0,
        available=distance <= range_metres,
    )

    simulation_state["links"][link_id] = link

    # Persist to DB
    conn = get_db()
    cur = conn.cursor()
    cur.execute(
        """
        INSERT OR REPLACE INTO links (id, sender_id, receiver_id, distance, range, quality, available, status)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            link_id,
            sender_id,
            receiver_id,
            distance,
            range_metres,
            link.quality,
            link.available,
            link.status,
        ),
    )
    conn.commit()
    conn.close()

    await _broadcast_state()
    return {"success": True, "link_id": link.id, "distance": link.distance, "range": link.range, "available": link.available}


@app.get("/api/network/links")
async def list_links():
    """List all radio links."""
    await ensure_initialized()
    return {"links": _serialize_links()}


# ---------------------------------------------------------------------------
# API Routes - Scenario Management
# ---------------------------------------------------------------------------

SCENARIOS = {
    "kerry_flood": {
        "name": "Kerry Flood Peer Mesh (10 Survivors, 3 km Digi XBee)",
        "description": "10 survivor devices forming a pure peer-to-peer DigiMesh without dedicated relays (3 km radius)",
        "base_station_position": {"x": 0, "y": 0, "z": 0},
        "survivor_positions": [
            {"device_id": "SURVIVOR-01", "x": 1200, "y": 900, "z": 0},
            {"device_id": "SURVIVOR-02", "x": -1800, "y": 1200, "z": 0},
            {"device_id": "SURVIVOR-03", "x": 1900, "y": -1400, "z": 0},
            {"device_id": "SURVIVOR-04", "x": -1100, "y": -1700, "z": 0},
            {"device_id": "SURVIVOR-05", "x": 3600, "y": 2200, "z": 0},
            {"device_id": "SURVIVOR-06", "x": 5000, "y": 1000, "z": 0},
            {"device_id": "SURVIVOR-07", "x": -3800, "y": 2400, "z": 0},
            {"device_id": "SURVIVOR-08", "x": 3200, "y": -2800, "z": 0},
            {"device_id": "SURVIVOR-09", "x": -3100, "y": -3200, "z": 0},
            {"device_id": "SURVIVOR-10", "x": -4800, "y": -4200, "z": 0},
        ],
        "relay_positions": [],
        "communication_radius": 3000,
    },
    "earthquake": {
        "name": "Urban Earthquake Mesh (10 Survivors, 2.2 km Urban Range)",
        "description": "Dense urban disaster scenario where survivors relay through adjacent units",
        "base_station_position": {"x": 0, "y": 0, "z": 0},
        "survivor_positions": [
            {"device_id": "SURVIVOR-01", "x": 900, "y": 800, "z": 0},
            {"device_id": "SURVIVOR-02", "x": -1200, "y": 700, "z": 0},
            {"device_id": "SURVIVOR-03", "x": 1100, "y": -1100, "z": 0},
            {"device_id": "SURVIVOR-04", "x": -900, "y": -1300, "z": 0},
            {"device_id": "SURVIVOR-05", "x": 2400, "y": 1800, "z": 0},
            {"device_id": "SURVIVOR-06", "x": 3800, "y": 2400, "z": 0},
            {"device_id": "SURVIVOR-07", "x": -2700, "y": 1900, "z": 0},
            {"device_id": "SURVIVOR-08", "x": 2600, "y": -2200, "z": 0},
            {"device_id": "SURVIVOR-09", "x": -2300, "y": -2500, "z": 0},
            {"device_id": "SURVIVOR-10", "x": -3800, "y": -3200, "z": 0},
        ],
        "relay_positions": [],
        "communication_radius": 2200,
    },
    "custom": {
        "name": "Custom Drag-and-Drop Mesh (10 Survivors)",
        "description": "Drag all 10 survivor units freely to design your custom mesh topology",
        "base_station_position": {"x": 0, "y": 0, "z": 0},
        "survivor_positions": [
            {"device_id": "SURVIVOR-01", "x": 1000, "y": 600, "z": 0},
            {"device_id": "SURVIVOR-02", "x": 2200, "y": 1200, "z": 0},
            {"device_id": "SURVIVOR-03", "x": 3500, "y": 1800, "z": 0},
            {"device_id": "SURVIVOR-04", "x": 4900, "y": 1400, "z": 0},
            {"device_id": "SURVIVOR-05", "x": -1200, "y": 900, "z": 0},
            {"device_id": "SURVIVOR-06", "x": -2900, "y": 1600, "z": 0},
            {"device_id": "SURVIVOR-07", "x": 800, "y": -1400, "z": 0},
            {"device_id": "SURVIVOR-08", "x": 2100, "y": -2600, "z": 0},
            {"device_id": "SURVIVOR-09", "x": -1400, "y": -1500, "z": 0},
            {"device_id": "SURVIVOR-10", "x": -3200, "y": -2400, "z": 0},
        ],
        "relay_positions": [],
        "communication_radius": 3000,
    },
}


async def _apply_scenario(scenario_name: str, clear_incidents: bool = True) -> dict:
    """Reset simulation topology to the selected scenario and recalculate links."""
    scenario = SCENARIOS.get(scenario_name, SCENARIOS["kerry_flood"])
    simulation_state["scenario_id"] = scenario_name

    if clear_incidents:
        simulation_state["packets"] = {}
        simulation_state["incidents"] = {}
        simulation_state["security_events"] = []
        simulation_state["seen_sequences"] = {}
        simulation_state["used_nonces"] = set()
        simulation_state["tx_counters"] = {}

    if simulation_state["base_station"] is None:
        simulation_state["base_station"] = BaseStation()

    simulation_state["base_station"].is_online = True
    simulation_state["base_station"].status = "online"
    bs_pos = scenario["base_station_position"]
    simulation_state["base_station"].position = Position3D(
        x=float(bs_pos["x"]), y=float(bs_pos["y"]), z=float(bs_pos.get("z", 0))
    )

    new_devices: Dict[str, SurvivorDevice] = {}
    conn = get_db()
    cur = conn.cursor()
    cur.execute("DELETE FROM devices")
    cur.execute("DELETE FROM relay_nodes")
    if clear_incidents:
        cur.execute("DELETE FROM incidents")
        cur.execute("DELETE FROM messages")
        cur.execute("DELETE FROM security_events")
        cur.execute("DELETE FROM incident_acknowledgements")

    for spec in scenario.get("survivor_positions", []):
        pos = Position3D(x=float(spec["x"]), y=float(spec["y"]), z=float(spec.get("z", 0)))
        lat, lon = position_to_latlon(pos)
        dev = SurvivorDevice(
            id=str(uuid.uuid4()),
            device_id=spec["device_id"],
            type="survivor",
            position=pos,
            gps_fix=GPSFix(latitude=lat, longitude=lon, accuracy=5.0, status="ACQUIRING"),
        )
        new_devices[dev.id] = dev
        cur.execute(
            """
            INSERT OR REPLACE INTO devices (id, type, status, battery_percentage, position_x, position_y, position_z, device_id, last_seen, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (dev.id, dev.type, dev.status, dev.battery.percentage, pos.x, pos.y, pos.z, dev.device_id, dev.last_seen, time.time()),
        )

    for spec in scenario.get("relay_positions", []):
        pos = Position3D(x=float(spec["x"]), y=float(spec["y"]), z=float(spec.get("z", 0)))
        relay = SurvivorDevice(
            id=str(uuid.uuid4()),
            device_id=spec["device_id"],
            type="relay",
            position=pos,
        )
        new_devices[relay.id] = relay
        cur.execute(
            """
            INSERT OR REPLACE INTO devices (id, type, status, battery_percentage, position_x, position_y, position_z, device_id, last_seen, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (relay.id, relay.type, relay.status, relay.battery.percentage, pos.x, pos.y, pos.z, relay.device_id, relay.last_seen, time.time()),
        )
        cur.execute(
            """
            INSERT OR REPLACE INTO relay_nodes (id, device_id, status, battery_percentage, position_x, position_y, position_z)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (relay.id, relay.id, "online", 100, pos.x, pos.y, pos.z),
        )

    conn.commit()
    conn.close()

    simulation_state["devices"] = new_devices
    simulation_state["config"]["communication_radius"] = scenario.get("communication_radius", 500)
    await _recalculate_all_links()
    return scenario


@app.post("/api/scenarios/load")
@app.get("/api/scenarios/load")
async def load_scenario(scenario_name: str = "kerry_flood"):
    """Load a predefined demonstration scenario."""
    scenario = await _apply_scenario(scenario_name)
    return {"success": True, "scenario_name": scenario_name, "scenario": scenario}


@app.get("/api/scenarios/available")
async def list_scenarios():
    """List available predefined scenarios."""
    return {
        "scenarios": [
            {"name": key, "display_name": val["name"], "description": val["description"]}
            for key, val in SCENARIOS.items()
        ]
    }


@app.post("/api/simulation/reset")
async def reset_simulation(scenario_name: str = "kerry_flood"):
    """Reset simulation incidents, packets, security state, and reload scenario."""
    simulation_state["packets"] = {}
    simulation_state["incidents"] = {}
    simulation_state["security_events"] = []
    simulation_state["seen_sequences"] = {}
    simulation_state["used_nonces"] = set()
    simulation_state["clock"] = 0.0

    conn = get_db()
    cur = conn.cursor()
    cur.execute("DELETE FROM incidents")
    cur.execute("DELETE FROM messages")
    cur.execute("DELETE FROM security_events")
    cur.execute("DELETE FROM incident_acknowledgements")
    conn.commit()
    conn.close()

    scenario = await _apply_scenario(scenario_name)
    return {"success": True, "scenario": scenario}


# ---------------------------------------------------------------------------
# Internal: Route SOS packet through network
# ---------------------------------------------------------------------------


def _build_network_graph() -> Dict[str, List[RadioLink]]:
    """Build adjacency graph using only available links between online nodes."""
    online_ids = set()
    bs = simulation_state["base_station"]
    if bs and bs.is_online and bs.status == "online":
        online_ids.add(bs.device_id)
    for dev in simulation_state["devices"].values():
        if dev.status == "online":
            online_ids.add(dev.device_id)

    network_graph: Dict[str, List[RadioLink]] = {}
    for link in simulation_state["links"].values():
        if link.available and link.sender_id in online_ids and link.receiver_id in online_ids:
            network_graph.setdefault(link.sender_id, []).append(link)
            network_graph.setdefault(link.receiver_id, []).append(link)
    return network_graph


def _find_best_peer_relay_path(source_id: str) -> Optional[List[str]]:
    """
    When the Home Base Server is offline or unreachable, find a path to the nearest
    reachable online peer survivor device (closest to the base station) for store-and-forward buffering.
    """
    network_graph = _build_network_graph()
    bs_pos = simulation_state["base_station"].position
    peers = [
        d for d in simulation_state["devices"].values()
        if d.device_id != source_id and d.status == "online"
    ]
    peers.sort(key=lambda r: r.position.distance_to(bs_pos))
    for peer in peers:
        path = find_routing_path(network_graph, source_id, peer.device_id, max_hops=10)
        if path and len(path) > 1:
            return path
    return None


async def _broadcast_hop_event(packet: MessagePacket, from_node: str, to_node: str, route: List[str], status: str):
    """Broadcast live hop-by-hop packet transit event to WebSocket clients."""
    disconnected = set()
    payload = {
        "type": "packet_hop",
        "packet_id": packet.id,
        "from_node": from_node,
        "to_node": to_node,
        "route": route,
        "status": status,
        "hop_count": packet.hop_count,
    }
    for ws in simulation_state["web_connections"]:
        try:
            await ws.send_json(payload)
        except Exception:
            disconnected.add(ws)
    simulation_state["web_connections"] -= disconnected


async def _route_sos_packet(packet: MessagePacket, device: SurvivorDevice, incident_id: str):
    """
    Route an SOS packet from survivor to gateway through the mesh network.
    Uses graph-based routing with cost considerations.
    """
    network_graph = _build_network_graph()
    source_id = device.device_id
    target_id = simulation_state["base_station"].device_id

    route = find_routing_path(network_graph, source_id, target_id, max_hops=10)

    if route:
        await _execute_route_hops(packet, device, route, incident_id)
    else:
        await _handle_no_route(packet, device, incident_id)


async def _handle_route_failure(
    packet: MessagePacket, device: SurvivorDevice, failed_route: List[str], failed_hop: int, incident_id: str
):
    """Recalculate alternate route on mid-flight link failure, or queue for retry."""
    await _record_security_event(
        "route_failure",
        packet.message_id,
        device.device_id,
        f"Link broken at hop {failed_hop + 1} on route {' -> '.join(failed_route)}",
    )
    if simulation_state["config"].get("enable_route_recalculation", True):
        network_graph = _build_network_graph()
        target_id = simulation_state["base_station"].device_id
        alt_route = find_routing_path(network_graph, device.device_id, target_id, max_hops=10)
        if alt_route:
            await _execute_route_hops(packet, device, alt_route, incident_id)
            return
    await _handle_no_route(packet, device, incident_id)


async def _execute_route_hops(
    packet: MessagePacket, device: SurvivorDevice, route: List[str], incident_id: str
):
    """Execute the route hops for an SOS packet with real-time hop telemetry."""
    current_hop = 0
    max_hops = len(route) - 1
    packet.route_path = list(route)
    packet.buffered_at_node = None

    if incident_id in simulation_state["incidents"]:
        inc = simulation_state["incidents"][incident_id]
        inc["route_path"] = list(route)
        inc["route_taken"] = " -> ".join(route)
        inc["buffered_at_node"] = None

    while current_hop < max_hops:
        current_node = route[current_hop]
        next_node = route[current_hop + 1]

        link = None
        for l in simulation_state["links"].values():
            if (l.sender_id == current_node and l.receiver_id == next_node) or (
                l.sender_id == next_node and l.receiver_id == current_node
            ):
                link = l
                break

        if not link or not link.available:
            await _handle_route_failure(packet, device, route, current_hop, incident_id)
            return

        packet.active_hop_from = current_node
        packet.active_hop_to = next_node
        packet.mark_relayed(current_hop + 1)
        if current_node != device.device_id:
            _consume_radio_battery(current_node)
        if incident_id in simulation_state["incidents"]:
            inc = simulation_state["incidents"][incident_id]
            inc["active_hop_from"] = current_node
            inc["active_hop_to"] = next_node
            inc["hops"] = current_hop + 1

        await _broadcast_hop_event(packet, current_node, next_node, route, "IN_TRANSIT")
        await _broadcast_state()
        await asyncio.sleep(simulation_state["config"]["transmission_delay"])

        if simulation_state["config"]["packet_loss_probability"] > 0:
            if random.random() < simulation_state["config"]["packet_loss_probability"]:
                packet.lost = True
                packet.status = "LOST"
                await _record_security_event(
                    "packet_loss",
                    packet.message_id,
                    device.device_id,
                    f"Simulated RF packet loss at hop {current_hop + 1} ({current_node} -> {next_node}); queuing retry",
                )
                await _handle_no_route(packet, device, incident_id)
                return

        packet.routing_metadata = json.dumps(
            {
                "route": route[: current_hop + 2],
                "current_hop": current_hop + 1,
                "next_hop": next_node,
            }
        )

        current_hop += 1

        if next_node == simulation_state["base_station"].device_id:
            packet.active_hop_from = None
            packet.active_hop_to = None
            packet.mark_received_by_gateway()
            await _handle_gateway_reception(packet, device, route, incident_id)
            return

    await _handle_no_route(packet, device, incident_id)


async def _handle_gateway_reception(
    packet: MessagePacket, device: SurvivorDevice, route: List[str], incident_id: str
):
    """Verify AES-256-GCM authentication tag, persist incident, and trigger return ACK."""
    is_valid, decrypted, reason = _decrypt_and_verify_payload(
        packet.payload_encrypted,
        packet.payload_nonce,
        device.encrypted_key,
        device.device_id,
    )
    if not is_valid:
        packet.lost = True
        packet.status = "REJECTED"
        await _record_security_event(
            "tamper_or_replay_rejected",
            packet.message_id,
            device.device_id,
            f"Gateway rejected packet: {reason}",
        )
        if incident_id in simulation_state["incidents"]:
            simulation_state["incidents"][incident_id]["status"] = "REJECTED"
            simulation_state["incidents"][incident_id]["delivery_state"] = "REJECTED"
        await _broadcast_state()
        return

    packet.mark_validated()
    now = time.time()
    route_str = " -> ".join(route)
    hops = max(0, len(route) - 1)

    try:
        conn = get_db()
        cur = conn.cursor()
        cur.execute(
            """
            UPDATE messages SET status = 'RECORDED', hop_count = ?, delivery_time = ? WHERE id = ?
            """,
            (hops, now, packet.id),
        )
        cur.execute(
            """
            UPDATE incidents SET status = 'RECEIVED', route_taken = ?, hops = ?, recorded_time = ? WHERE id = ?
            """,
            (route_str, hops, now, incident_id),
        )
        conn.commit()
        conn.close()
    except Exception as exc:
        # Never report RECORDED if database commit fails
        if incident_id in simulation_state["incidents"]:
            inc = simulation_state["incidents"][incident_id]
            inc["status"] = "RECEIVED"
            inc["delivery_state"] = "RECEIVED_DB_ERROR"
            inc["route_taken"] = route_str
            inc["route_path"] = list(route)
            inc["hops"] = hops
        simulation_state["security_events"].append(
            {
                "id": str(uuid.uuid4()),
                "event_type": "database_write_failure",
                "message_id": packet.message_id,
                "device_id": device.device_id,
                "details": f"SQLite commit failed before RECORDED: {exc}",
                "detected_at": time.time(),
            }
        )
        await _broadcast_state()
        return

    packet.mark_recorded()

    if incident_id in simulation_state["incidents"]:
        inc = simulation_state["incidents"][incident_id]
        inc["status"] = "RECEIVED"
        inc["delivery_state"] = "RECORDED"
        inc["route_taken"] = route_str
        inc["route_path"] = list(route)
        inc["active_hop_from"] = None
        inc["active_hop_to"] = None
        inc["buffered_at_node"] = None
        inc["hops"] = hops
        inc["recorded_time"] = now

    if IS_SERVERLESS:
        await _send_acknowledgement_back(packet, device, route, incident_id)
    else:
        asyncio.create_task(_send_acknowledgement_back(packet, device, route, incident_id))
    await _broadcast_state()


async def _send_acknowledgement_back(
    packet: MessagePacket, device: SurvivorDevice, route: List[str], incident_id: str
):
    """Traverse reverse mesh path from Home Base Server back to survivor and persist ACK."""
    rev_route = list(reversed(route)) if route and len(route) > 1 else [simulation_state["base_station"].device_id, device.device_id]
    current_pos = rev_route[0]
    target_id = device.device_id
    ack_delivered = True
    actual_ack_path = [current_pos]

    idx = 0
    while current_pos != target_id and idx < 12:
        idx += 1
        graph = _build_network_graph()
        intended_next = rev_route[idx] if idx < len(rev_route) else target_id
        reachable_nbrs = {
            (lk.receiver_id if lk.sender_id == current_pos else lk.sender_id)
            for lk in graph.get(current_pos, [])
        }
        if intended_next not in reachable_nbrs:
            rerouted = find_routing_path(graph, current_pos, target_id, max_hops=10)
            if not rerouted or len(rerouted) < 2:
                ack_delivered = False
                break
            intended_next = rerouted[1]
            rev_route = actual_ack_path[:-1] + rerouted

        await _broadcast_hop_event(packet, current_pos, intended_next, rev_route, "ACK_IN_TRANSIT")
        await asyncio.sleep(min(0.18, simulation_state["config"]["transmission_delay"]))
        actual_ack_path.append(intended_next)
        current_pos = intended_next

    if not ack_delivered or current_pos != target_id:
        await _record_security_event(
            "ack_return_blocked",
            packet.message_id,
            device.device_id,
            f"Return mesh path severed at {current_pos}; ACK queued for reconnection",
        )
        await _broadcast_state()
        return

    now = time.time()
    if incident_id in simulation_state["incidents"]:
        simulation_state["incidents"][incident_id]["acknowledgement_received"] = True
        simulation_state["incidents"][incident_id]["ack_route"] = actual_ack_path

    conn = get_db()
    cur = conn.cursor()
    cur.execute(
        """
        UPDATE incidents SET acknowledgement_received = 1 WHERE id = ?
        """,
        (incident_id,),
    )
    cur.execute(
        """
        INSERT OR REPLACE INTO incident_acknowledgements (id, incident_id, device_id, acknowledged_by, status, delivered_at, created_at)
        VALUES (?, ?, ?, ?, 'DELIVERED', ?, ?)
        """,
        (str(uuid.uuid4()), incident_id, device.device_id, simulation_state["base_station"].device_id, now, now),
    )
    conn.commit()
    conn.close()
    await _broadcast_state()


async def _handle_no_route(packet: MessagePacket, device: SurvivorDevice, incident_id: str):
    """
    Handle case where Base Server is offline or unreachable.
    If peer relays are reachable, forward over the mesh to the best peer relay
    for store-and-forward buffering; otherwise buffer on the originating device.
    """
    packet.lost = True
    packet.status = "QUEUED"
    packet.active_hop_from = None
    packet.active_hop_to = None

    peer_path = _find_best_peer_relay_path(device.device_id)
    buffered_node = peer_path[-1] if peer_path else device.device_id
    packet.buffered_at_node = buffered_node
    packet.route_path = peer_path if peer_path else [device.device_id]

    if peer_path and len(peer_path) > 1:
        for idx in range(len(peer_path) - 1):
            hop_from = peer_path[idx]
            hop_to = peer_path[idx + 1]
            packet.active_hop_from = hop_from
            packet.active_hop_to = hop_to
            if incident_id in simulation_state["incidents"]:
                inc = simulation_state["incidents"][incident_id]
                inc["active_hop_from"] = hop_from
                inc["active_hop_to"] = hop_to
                inc["route_path"] = list(peer_path)
            await _broadcast_hop_event(packet, hop_from, hop_to, peer_path, "PEER_BUFFERING")
            await asyncio.sleep(min(0.4, simulation_state["config"]["transmission_delay"]))
        packet.active_hop_from = None
        packet.active_hop_to = None
        await _record_security_event(
            "peer_mesh_buffered",
            packet.message_id,
            device.device_id,
            f"Base server unreachable; forwarded across peer mesh ({' -> '.join(peer_path)}) and buffered at {buffered_node}",
        )

    if packet not in device.sos_queue:
        device.sos_queue.append(packet)

    if len(device.sos_queue) > 10:
        device.sos_queue = device.sos_queue[-10:]

    if incident_id in simulation_state["incidents"]:
        inc = simulation_state["incidents"][incident_id]
        inc["status"] = "QUEUED"
        inc["delivery_state"] = "TRANSMITTED"
        inc["buffered_at_node"] = buffered_node
        inc["active_hop_from"] = None
        inc["active_hop_to"] = None
        inc["route_path"] = list(packet.route_path)
        inc["route_taken"] = (
            f"{' -> '.join(peer_path)} [BUFFERED @ {buffered_node}]"
            if peer_path
            else f"Local queue on {device.device_id}"
        )

    conn = get_db()
    cur = conn.cursor()
    cur.execute(
        """
        UPDATE incidents SET status = 'QUEUED' WHERE id = ?
        """,
        (incident_id,),
    )
    conn.commit()
    conn.close()

    if not IS_SERVERLESS:
        asyncio.create_task(_retry_sos_packet(packet, device, incident_id))
    await _broadcast_state()


async def _flush_queued_packets():
    """Immediately attempt delivery of any QUEUED buffered packets when topology improves."""
    bs = simulation_state.get("base_station")
    if not bs or not bs.is_online:
        return
    graph = _build_network_graph()
    target_id = bs.device_id
    for inc_id, inc in list(simulation_state["incidents"].items()):
        if inc.get("status") != "QUEUED":
            continue
        pkt_id = inc.get("packet_id")
        pkt = simulation_state["packets"].get(pkt_id)
        dev = next((d for d in simulation_state["devices"].values() if d.device_id == inc.get("device_id")), None)
        if not pkt or not dev:
            continue
        start_id = pkt.buffered_at_node or dev.device_id
        route = find_routing_path(graph, start_id, target_id, max_hops=10)
        if not route and start_id != dev.device_id:
            route = find_routing_path(graph, dev.device_id, target_id, max_hops=10)
        if route:
            pkt.lost = False
            await _execute_route_hops(pkt, dev, route, inc_id)


async def _retry_sos_packet(packet: MessagePacket, device: SurvivorDevice, incident_id: str):
    """Retry sending SOS packet from device or buffered peer relay when connectivity changes."""
    max_retries = simulation_state["config"]["max_retries"]
    retry_interval = simulation_state["config"]["retry_interval"]

    for attempt in range(1, max_retries + 1):
        await asyncio.sleep(retry_interval)
        packet.retry_count = attempt
        if incident_id in simulation_state["incidents"]:
            simulation_state["incidents"][incident_id]["retry_count"] = attempt

        network_graph = _build_network_graph()
        target_id = simulation_state["base_station"].device_id
        # Prefer continuing from buffered relay if still online, else full path from survivor
        start_id = packet.buffered_at_node or device.device_id
        route = find_routing_path(network_graph, start_id, target_id, max_hops=10)
        if not route and start_id != device.device_id:
            route = find_routing_path(network_graph, device.device_id, target_id, max_hops=10)

        if route:
            packet.lost = False
            await _execute_route_hops(packet, device, route, incident_id)
            return
        await _broadcast_state()

    packet.lost = True
    packet.status = "FAILED"
    if incident_id in simulation_state["incidents"]:
        simulation_state["incidents"][incident_id]["status"] = "FAILED"

    conn = get_db()
    cur = conn.cursor()
    cur.execute(
        """
        UPDATE incidents SET status = 'FAILED' WHERE id = ?
        """,
        (incident_id,),
    )
    conn.commit()
    conn.close()

    await _broadcast_state()


async def _broadcast_state():
    """Broadcast current simulation state to all WebSocket clients."""
    ver = _bump_version()
    disconnected = set()
    for ws in simulation_state["web_connections"]:
        try:
            await ws.send_json(
                {
                    "type": "state_update",
                    "version": ver,
                    "clock": simulation_state["clock"],
                    "device_count": len(simulation_state["devices"]),
                    "packet_count": len(simulation_state["packets"]),
                    "incident_count": len(simulation_state["incidents"]),
                    "links_count": len(simulation_state["links"]),
                }
            )
        except Exception:
            disconnected.add(ws)

    simulation_state["web_connections"] -= disconnected


# ---------------------------------------------------------------------------
# API Routes - Incidents, Security & Messages
# ---------------------------------------------------------------------------


@app.get("/api/incidents")
async def list_incidents():
    """List all recorded and active incidents."""
    await ensure_initialized()
    return {"incidents": simulation_state["incidents"]}


@app.post("/api/incidents/{incident_id}/acknowledge")
async def acknowledge_incident(incident_id: str):
    """Acknowledge an incident from Rescue Command."""
    inc = simulation_state["incidents"].get(incident_id)
    if not inc:
        raise HTTPException(status_code=404, detail=f"Incident {incident_id} not found")

    now = time.time()
    inc["status"] = "ACKNOWLEDGED"
    inc["acknowledged_time"] = now

    conn = get_db()
    cur = conn.cursor()
    cur.execute(
        "UPDATE incidents SET status = 'ACKNOWLEDGED', acknowledged_time = ? WHERE id = ?",
        (now, incident_id),
    )
    conn.commit()
    conn.close()

    await _broadcast_state()
    return {"success": True, "incident": inc}


@app.post("/api/incidents/{incident_id}/assign")
async def assign_incident_team(incident_id: str, req: IncidentAssignRequest):
    """Assign a rescue team to an incident."""
    inc = simulation_state["incidents"].get(incident_id)
    if not inc:
        raise HTTPException(status_code=404, detail=f"Incident {incident_id} not found")

    inc["status"] = "RESCUE_ASSIGNED"
    inc["rescue_team_id"] = req.rescue_team_id

    conn = get_db()
    cur = conn.cursor()
    cur.execute(
        "UPDATE incidents SET status = 'RESCUE_ASSIGNED', rescue_team_id = ? WHERE id = ?",
        (req.rescue_team_id, incident_id),
    )
    conn.commit()
    conn.close()

    await _broadcast_state()
    return {"success": True, "incident": inc}


@app.post("/api/incidents/{incident_id}/resolve")
async def resolve_incident(incident_id: str):
    """Mark an incident as resolved and clear SOS state on the device."""
    inc = simulation_state["incidents"].get(incident_id)
    if not inc:
        raise HTTPException(status_code=404, detail=f"Incident {incident_id} not found")

    inc["status"] = "RESOLVED"
    for dev in simulation_state["devices"].values():
        if dev.device_id == inc["device_id"]:
            dev.is_sending_sos = False

    conn = get_db()
    cur = conn.cursor()
    cur.execute("UPDATE incidents SET status = 'RESOLVED' WHERE id = ?", (incident_id,))
    conn.commit()
    conn.close()

    await _broadcast_state()
    return {"success": True, "incident": inc}


@app.get("/api/messages")
async def list_messages():
    """List recent encrypted SOS message packets."""
    return {"messages": _serialize_messages()}


@app.get("/api/security-events")
async def list_security_events():
    """List recent security and transmission events."""
    return {"events": simulation_state["security_events"]}


@app.post("/api/security/verify-replay-test")
async def verify_replay_protection(packet_id: str):
    """Demonstrate replay rejection when an already-seen packet is replayed."""
    pkt = simulation_state["packets"].get(packet_id)
    if not pkt:
        raise HTTPException(status_code=404, detail=f"Packet {packet_id} not found")
    device = next((d for d in simulation_state["devices"].values() if d.device_id == pkt.sender_id), None)
    if not device:
        raise HTTPException(status_code=404, detail="Originating device not found")

    is_valid, _, reason = _decrypt_and_verify_payload(
        pkt.payload_encrypted, pkt.payload_nonce, device.encrypted_key, device.device_id
    )
    if not is_valid:
        await _record_security_event(
            "replay_attempt_blocked",
            pkt.message_id,
            device.device_id,
            f"Replay attempt blocked: {reason}",
        )
    return {"accepted": is_valid, "reason": reason}


# ---------------------------------------------------------------------------
# API Routes - Status/Control
# ---------------------------------------------------------------------------


@app.post("/api/network/node-control")
async def control_node(node_control: NodePowerState):
    """Power a node on/off or put it to sleep."""
    device = None
    for did, dev in simulation_state["devices"].items():
        if dev.device_id == node_control.node_id or did == node_control.node_id:
            device = dev
            break

    if not device:
        raise HTTPException(status_code=404, detail=f"Device {node_control.node_id} not found")

    if node_control.is_powered_on and not node_control.is_sleeping:
        device.status = "online"
        conn = get_db()
        cur = conn.cursor()
        cur.execute(
            "UPDATE devices SET status = 'online', is_powered_off = 0, is_sleeping = 0 WHERE device_id = ?",
            (device.device_id,),
        )
        conn.commit()
        conn.close()
    elif node_control.is_sleeping:
        device.status = "sleeping"
        device.battery.percentage = max(0, device.battery.percentage - 1)
        conn = get_db()
        cur = conn.cursor()
        cur.execute(
            "UPDATE devices SET status = 'sleeping', is_sleeping = 1 WHERE device_id = ?",
            (device.device_id,),
        )
        conn.commit()
        conn.close()
    else:
        device.status = "powered_off"
        conn = get_db()
        cur = conn.cursor()
        cur.execute(
            "UPDATE devices SET status = 'powered_off', is_powered_off = 1 WHERE device_id = ?",
            (device.device_id,),
        )
        conn.commit()
        conn.close()

    await _recalculate_all_links()
    if node_control.is_powered_on and not node_control.is_sleeping:
        await _flush_queued_packets()
    return {"success": True, "device_id": device.device_id, "status": device.status}


@app.post("/api/network/base-station-control")
async def control_base_station(ctrl: BaseStationControl):
    """Toggle Home Base Station Server online / outage state."""
    await ensure_initialized()
    async with STATE_LOCK:
        bs = simulation_state["base_station"]
        bs.is_online = ctrl.is_online
        bs.status = "online" if ctrl.is_online else "offline"
        if not ctrl.is_online:
            await _record_security_event(
                "base_station_outage",
                None,
                bs.device_id,
                "Home Base Station Server entered OUTAGE; mesh nodes will store-and-forward via peer relays",
            )
        else:
            await _record_security_event(
                "base_station_restored",
                None,
                bs.device_id,
                "Home Base Station Server restored ONLINE; queued mesh packets flushing",
            )
        await _recalculate_all_links()
        if ctrl.is_online:
            await _flush_queued_packets()
    return {"success": True, "is_online": bs.is_online, "status": bs.status}


@app.post("/api/network/radius")
async def update_communication_radius(radius_update: CommunicationRadiusUpdate):
    """Update the communication radius for all links."""
    await ensure_initialized()
    async with STATE_LOCK:
        simulation_state["config"]["communication_radius"] = radius_update.radius_metres
        await _recalculate_all_links()
        await _flush_queued_packets()
    return {
        "success": True,
        "communication_radius": simulation_state["config"]["communication_radius"],
    }


async def _recalculate_all_links():
    """Recalculate all radio links based on current positions, radius, and power state."""
    radius = simulation_state["config"]["communication_radius"]
    bs = simulation_state["base_station"]
    bs_position = bs.position
    bs_online = bs.is_online and bs.status == "online"

    simulation_state["links"] = {}

    for device_id, device in simulation_state["devices"].items():
        distance = calculate_link_distance(device.position, bs_position)
        nodes_online = bs_online and device.status == "online"
        available = nodes_online and distance <= radius
        quality = round(max(0.2, 1.0 - (distance / max(radius, 1.0)) * 0.6), 2) if available else 0.0

        link_id = str(uuid.uuid4())
        link = RadioLink(
            id=link_id,
            sender_id=device.device_id,
            receiver_id=bs.device_id,
            distance=round(distance, 2),
            range=radius,
            quality=quality,
            available=available,
            status="ACTIVE" if available else ("SLEEPING" if device.status == "sleeping" else "UNREACHABLE"),
        )
        simulation_state["links"][link_id] = link

    device_list = list(simulation_state["devices"].items())
    for i, (did1, dev1) in enumerate(device_list):
        for j, (did2, dev2) in enumerate(device_list):
            if i >= j:
                continue
            distance = dev1.position.distance_to(dev2.position)
            nodes_online = dev1.status == "online" and dev2.status == "online"
            available = nodes_online and distance <= radius
            quality = round(max(0.2, 1.0 - (distance / max(radius, 1.0)) * 0.6), 2) if available else 0.0

            link_id = str(uuid.uuid4())
            link = RadioLink(
                id=link_id,
                sender_id=dev1.device_id,
                receiver_id=dev2.device_id,
                distance=round(distance, 2),
                range=radius,
                quality=quality,
                available=available,
                status="ACTIVE" if available else "UNREACHABLE",
            )
            simulation_state["links"][link_id] = link

    conn = get_db()
    cur = conn.cursor()
    cur.execute("DELETE FROM links")
    for link in simulation_state["links"].values():
        cur.execute(
            """
            INSERT OR REPLACE INTO links (id, sender_id, receiver_id, distance, range, quality, available, status)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                link.id,
                link.sender_id,
                link.receiver_id,
                link.distance,
                link.range,
                link.quality,
                int(link.available),
                link.status,
            ),
        )
    conn.commit()
    conn.close()

    await _broadcast_state()


# ---------------------------------------------------------------------------
# Offline Topographic Map Tile Generator (Zero-Internet Disaster Mode)
# ---------------------------------------------------------------------------


def _fallback_topo_png(tx: int, ty: int) -> bytes:
    """Pure-Python lossless 256x256 PNG survey grid generator when Pillow is absent."""
    def _chunk(tag: bytes, data: bytes) -> bytes:
        crc = zlib.crc32(tag + data) & 0xFFFFFFFF
        return struct.pack("!I", len(data)) + tag + data + struct.pack("!I", crc)

    raw = bytearray()
    river_y = 60 + ((tx * 37 + ty * 19) % 130)
    for row in range(256):
        raw.append(0)
        is_grid_h = row % 64 == 0
        is_river = abs(row - river_y) <= 1 and (tx + ty) % 2 == 0
        for col in range(256):
            if is_river:
                raw.extend((147, 197, 253))
            elif is_grid_h or col % 64 == 0:
                raw.extend((214, 222, 232))
            else:
                raw.extend((238, 242, 246))
    ihdr = _chunk(b"IHDR", struct.pack("!IIBBBBB", 256, 256, 8, 2, 0, 0, 0))
    idat = _chunk(b"IDAT", zlib.compress(bytes(raw), level=6))
    iend = _chunk(b"IEND", b"")
    return b"\x89PNG\r\n\x1a\n" + ihdr + idat + iend


@app.get("/api/tiles/{z}/{x}/{y}.png")
async def get_offline_map_tile(z: int, x: int, y: int):
    """
    Generate deterministic 256x256 topographic survey map tiles locally
    so Rescue Command & Network Simulator operate 100% offline with zero internet.
    """
    if z < 0 or z > 22 or x < 0 or y < 0 or x >= (1 << z) or y >= (1 << z):
        raise HTTPException(status_code=400, detail="Invalid map tile coordinates")
    if Image is not None and ImageDraw is not None:
        img = Image.new("RGB", (256, 256), (238, 242, 246))
        draw = ImageDraw.Draw(img)

        for step in range(0, 256, 64):
            draw.line([(step, 0), (step, 255)], fill=(214, 222, 232), width=1)
            draw.line([(0, step), (255, step)], fill=(214, 222, 232), width=1)

        seed_val = (z * 73856093) ^ (x * 19349663) ^ (y * 83492791)
        rng = random.Random(seed_val)
        for _ in range(3):
            cx = rng.randint(-60, 316)
            cy = rng.randint(-60, 316)
            r = rng.randint(45, 160)
            draw.ellipse([(cx - r, cy - r), (cx + r, cy + r)], outline=(192, 204, 218), width=1)

        if (x + y) % 2 == 0:
            draw.line([(0, rng.randint(40, 215)), (255, rng.randint(40, 215))], fill=(147, 197, 253), width=3)
        else:
            draw.line([(rng.randint(40, 215), 0), (rng.randint(40, 215), 255)], fill=(203, 213, 225), width=2)

        draw.text((8, 6), f"TOPO Z{z} ({x},{y})", fill=(100, 116, 139))
        buf = io.BytesIO()
        img.save(buf, format="PNG")
        png_bytes = buf.getvalue()
    else:
        png_bytes = _fallback_topo_png(x, y)

    return Response(
        content=png_bytes,
        media_type="image/png",
        headers={"Cache-Control": "public, max-age=86400"},
    )


# ---------------------------------------------------------------------------
# Health check
# ---------------------------------------------------------------------------


@app.get("/api/health")
async def health_check():
    """Health check endpoint."""
    await ensure_initialized()
    bs = simulation_state["base_station"]
    return {
        "status": "healthy",
        "version": simulation_state.get("version", 1),
        "simulation_clock": simulation_state["clock"],
        "device_count": len(simulation_state["devices"]),
        "packet_count": len(simulation_state["packets"]),
        "incident_count": len(simulation_state["incidents"]),
        "links_count": len(simulation_state["links"]),
        "communication_radius": simulation_state["config"]["communication_radius"],
        "scenario_id": simulation_state["scenario_id"],
        "base_station_online": bool(bs and bs.is_online),
        "websocket_supported": not IS_SERVERLESS,
        "encryption": "AES-256-GCM",
    }


@app.get("/api/simulation/snapshot")
async def simulation_snapshot():
    """Unified single-request snapshot for efficient frontend & serverless syncing."""
    await ensure_initialized()
    bs = simulation_state["base_station"]
    dev_payload = _serialize_devices()
    return {
        "version": simulation_state.get("version", 1),
        "status": "healthy",
        "simulation_clock": simulation_state["clock"],
        "communication_radius": simulation_state["config"]["communication_radius"],
        "scenario_id": simulation_state["scenario_id"],
        "base_station_online": bool(bs and bs.is_online),
        "websocket_supported": not IS_SERVERLESS,
        "encryption": "AES-256-GCM",
        "devices": dev_payload["devices"],
        "base_station": dev_payload["base_station"],
        "links": _serialize_links(),
        "incidents": simulation_state["incidents"],
        "messages": _serialize_messages(),
        "security_events": simulation_state["security_events"],
    }


# ---------------------------------------------------------------------------
# Startup event
# ---------------------------------------------------------------------------


@app.on_event("startup")
async def startup_event():
    """Initialize on startup with Kerry Flood scenario."""
    if simulation_state["base_station"] is None:
        simulation_state["base_station"] = BaseStation()

    if not simulation_state["devices"]:
        await _apply_scenario("kerry_flood")
    else:
        await _recalculate_all_links()

    print("RESQFIND Simulation Backend started successfully")


# ---------------------------------------------------------------------------
# Production Static Frontend Hosting (serves frontend/dist on hosted domains)
# ---------------------------------------------------------------------------

FRONTEND_DIST = REPO_ROOT / "frontend" / "dist"
if FRONTEND_DIST.exists():
    assets_dir = FRONTEND_DIST / "assets"
    components_dir = FRONTEND_DIST / "components"
    if assets_dir.exists():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")
    if components_dir.exists():
        app.mount("/components", StaticFiles(directory=str(components_dir)), name="components")

    @app.get("/")
    async def serve_spa_root():
        return FileResponse(str(FRONTEND_DIST / "index.html"))


if __name__ == "__main__":
    import uvicorn

    host = os.getenv("HOST", "127.0.0.1")
    port = int(os.getenv("PORT", "8000"))
    uvicorn.run(app, host=host, port=port)
