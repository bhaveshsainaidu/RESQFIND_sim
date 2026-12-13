"""Heavy-duty end-to-end test suite for the 10-Survivor Peer-Mesh RESQFIND Simulator."""
import sys
import time
from pathlib import Path

try:
    import pytest
except ImportError:
    pytest = None

from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "app"))
import main  # noqa: E402


if pytest:
    @pytest.fixture
    def client():
        with TestClient(main.app) as c:
            c.post("/api/simulation/reset?scenario_name=kerry_flood")
            main.simulation_state["config"]["packet_loss_probability"] = 0.0
            main.simulation_state["config"]["transmission_delay"] = 0.04
            main.simulation_state["config"]["gps_acquisition_delay"] = 0.08
            main.simulation_state["config"]["retry_interval"] = 0.1
            yield c


def test_health_and_10_survivor_no_relay_mesh(client):
    resp = client.get("/api/health")
    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] == "healthy"
    assert data["device_count"] == 10
    assert data["communication_radius"] == 3000
    assert data["base_station_online"] is True
    assert data["encryption"] == "AES-256-GCM"

    devices = client.get("/api/devices").json()["devices"]
    assert len(devices) == 10
    assert all(d["type"] == "survivor" for d in devices.values())


def test_multihop_peer_survivor_mesh_5km_and_direct(client):
    r1 = client.post("/api/sos/activate", json={"device_id": "SURVIVOR-01", "force_immediate": True}).json()
    r6 = client.post("/api/sos/activate", json={"device_id": "SURVIVOR-06", "force_immediate": True}).json()
    inc1_id, inc6_id, pkt6_id = r1["incident_id"], r6["incident_id"], r6["packet_id"]

    for _ in range(30):
        incs = client.get("/api/incidents").json()["incidents"]
        if (
            incs[inc1_id]["delivery_state"] == "RECORDED"
            and incs[inc6_id]["delivery_state"] == "RECORDED"
            and incs[inc6_id]["gps_status"] == "FIX_ACQUIRED"
        ):
            break
        time.sleep(0.08)

    incs = client.get("/api/incidents").json()["incidents"]
    assert incs[inc1_id]["hops"] == 1
    assert incs[inc6_id]["delivery_state"] == "RECORDED"
    assert incs[inc6_id]["hops"] >= 2
    assert "SURVIVOR-05" in incs[inc6_id]["route_taken"]
    assert incs[inc6_id]["gps_status"] == "FIX_ACQUIRED"

    replay = client.post(f"/api/security/verify-replay-test?packet_id={pkt6_id}").json()
    assert replay["accepted"] is False
    assert "replay_detected" in replay["reason"]

    assert client.post(f"/api/incidents/{inc6_id}/acknowledge").json()["incident"]["status"] == "ACKNOWLEDGED"
    assert (
        client.post(f"/api/incidents/{inc6_id}/assign", json={"rescue_team_id": "RESCUE-01"}).json()["incident"][
            "status"
        ]
        == "RESCUE_ASSIGNED"
    )
    assert client.post(f"/api/incidents/{inc6_id}/resolve").json()["incident"]["status"] == "RESOLVED"


def test_10_survivor_concurrent_sos_storm(client):
    # Activate SOS across all 10 survivors back-to-back and verify unique nonces & delivery
    inc_ids = []
    for i in range(1, 11):
        res = client.post(
            "/api/sos/activate",
            json={"device_id": f"SURVIVOR-{i:02d}", "force_immediate": True},
        )
        assert res.status_code == 200
        inc_ids.append(res.json()["incident_id"])

    for _ in range(50):
        incs = client.get("/api/incidents").json()["incidents"]
        if all(incs[iid]["delivery_state"] == "RECORDED" for iid in inc_ids):
            break
        time.sleep(0.1)

    incs = client.get("/api/incidents").json()["incidents"]
    for iid in inc_ids:
        assert incs[iid]["delivery_state"] == "RECORDED"

    msgs = client.get("/api/messages").json()["messages"]
    nonces = {m["payload_nonce"] for m in msgs}
    assert len(nonces) == len(msgs) == 10


def test_tamper_detection_rejected(client):
    resp = client.post(
        "/api/sos/activate",
        json={"device_id": "SURVIVOR-02", "force_immediate": True, "simulate_tamper": True},
    )
    assert resp.status_code == 200
    incident_id = resp.json()["incident_id"]

    for _ in range(25):
        inc = client.get("/api/incidents").json()["incidents"][incident_id]
        if inc["status"] == "REJECTED":
            break
        time.sleep(0.08)

    assert client.get("/api/incidents").json()["incidents"][incident_id]["status"] == "REJECTED"
    events = client.get("/api/security-events").json()["events"]
    assert any(e["event_type"] == "tamper_or_replay_rejected" for e in events)


def test_peer_node_off_and_base_outage_buffers_then_recovers(client):
    client.post("/api/network/base-station-control", json={"is_online": False})
    sos = client.post("/api/sos/activate", json={"device_id": "SURVIVOR-05", "force_immediate": True}).json()
    inc_id = sos["incident_id"]

    for _ in range(25):
        inc = client.get("/api/incidents").json()["incidents"][inc_id]
        if inc["status"] == "QUEUED" and inc.get("buffered_at_node"):
            break
        time.sleep(0.08)

    inc = client.get("/api/incidents").json()["incidents"][inc_id]
    assert inc["status"] == "QUEUED"
    assert inc["buffered_at_node"].startswith("SURVIVOR-")

    client.post("/api/network/base-station-control", json={"is_online": True})
    for _ in range(30):
        inc = client.get("/api/incidents").json()["incidents"][inc_id]
        if inc["delivery_state"] == "RECORDED":
            break
        time.sleep(0.08)

    assert inc["delivery_state"] == "RECORDED"


def test_drag_into_radius_switches_multihop_to_direct(client):
    # Drag SURVIVOR-06 from 5.1 km into 1.0 km -> hop count becomes 1 direct
    pos_resp = client.put("/api/devices/SURVIVOR-06/position", json={"x": 600, "y": 800, "z": 0})
    assert pos_resp.status_code == 200

    sos = client.post("/api/sos/activate", json={"device_id": "SURVIVOR-06", "force_immediate": True}).json()
    inc_id = sos["incident_id"]

    for _ in range(25):
        inc = client.get("/api/incidents").json()["incidents"][inc_id]
        if inc["delivery_state"] == "RECORDED":
            break
        time.sleep(0.08)

    inc = client.get("/api/incidents").json()["incidents"][inc_id]
    assert inc["hops"] == 1
    assert inc["route_path"] == ["SURVIVOR-06", "GATEWAY-001"]


def test_websocket_and_all_scenarios_and_static_dist(client):
    with client.websocket_connect("/ws") as ws:
        msg = ws.receive_json()
        assert msg["type"] == "state_update"
        assert msg["device_count"] == 10

    for scen in ("earthquake", "custom", "kerry_flood"):
        r = client.post(f"/api/scenarios/load?scenario_name={scen}")
        assert r.status_code == 200
        assert r.json()["scenario_name"] == scen

    rad = client.post("/api/network/radius", json={"radius_metres": 6500})
    assert rad.status_code == 200
    assert rad.json()["communication_radius"] == 6500

    tile_resp = client.get("/api/tiles/12/1940/1344.png")
    assert tile_resp.status_code == 200
    assert tile_resp.headers["content-type"] == "image/png"
    assert tile_resp.content[:4] == b"\x89PNG"

    if main.FRONTEND_DIST.exists():
        root_resp = client.get("/")
        assert root_resp.status_code == 200
        assert "RESQFIND" in root_resp.text
        img_resp = client.get("/components/teensy41.jpg")
        assert img_resp.status_code == 200


def test_packet_loss_retries_and_delayed_ack(client):
    # Force 100% loss initially so packet logs packet_loss and queues for retry, then clear loss
    main.simulation_state["config"]["packet_loss_probability"] = 1.0
    main.simulation_state["config"]["retry_interval"] = 0.12
    main.simulation_state["config"]["transmission_delay"] = 0.03

    res = client.post("/api/sos/activate", json={"device_id": "SURVIVOR-01", "force_immediate": True}).json()
    iid = res["incident_id"]
    time.sleep(0.1)
    assert any(e["event_type"] == "packet_loss" for e in client.get("/api/security-events").json()["events"])

    main.simulation_state["config"]["packet_loss_probability"] = 0.0
    for _ in range(30):
        inc = client.get("/api/incidents").json()["incidents"][iid]
        if inc["delivery_state"] == "RECORDED" and inc["acknowledgement_received"] is True:
            break
        time.sleep(0.08)

    inc = client.get("/api/incidents").json()["incidents"][iid]
    assert inc["delivery_state"] == "RECORDED"
    assert inc["acknowledgement_received"] is True


def test_db_write_failure_never_marks_recorded(client):
    res = client.post("/api/sos/activate", json={"device_id": "SURVIVOR-01", "force_immediate": True}).json()
    iid = res["incident_id"]
    pkt_id = res["packet_id"]
    pkt = main.simulation_state["packets"][pkt_id]
    dev = next(d for d in main.simulation_state["devices"].values() if d.device_id == "SURVIVOR-01")

    orig_get_db = main.get_db
    class FailingConn:
        def cursor(self): return self
        def execute(self, *a, **kw): raise RuntimeError("simulated disk full")
        def commit(self): pass
        def close(self): pass

    try:
        main.get_db = lambda: FailingConn()
        import asyncio
        # Use fresh nonce/seq on packet so verification passes up to DB commit
        dev.sequence_number += 1
        ct, nonce, tag = main._encrypt_payload({"device_id": "SURVIVOR-01", "sequence_number": dev.sequence_number}, dev.encrypted_key)
        pkt.payload_encrypted, pkt.payload_nonce, pkt.payload_auth_tag = ct, nonce, tag
        asyncio.run(main._handle_gateway_reception(pkt, dev, ["SURVIVOR-01", "GATEWAY-001"], iid))
    finally:
        main.get_db = orig_get_db

    inc = client.get("/api/incidents").json()["incidents"][iid]
    assert inc["delivery_state"] == "RECEIVED_DB_ERROR"
    assert any(e["event_type"] == "database_write_failure" for e in client.get("/api/security-events").json()["events"])


def test_duplicate_sos_prevention_sleep_battery_and_max_retries_fail(client):
    # Duplicate non-forced SOS raises 400 when already active
    r1 = client.post("/api/sos/activate", json={"device_id": "SURVIVOR-01", "force_immediate": False})
    assert r1.status_code == 200
    r2 = client.post("/api/sos/activate", json={"device_id": "SURVIVOR-01", "force_immediate": False})
    assert r2.status_code == 400

    # Sleep mode discharges battery by 1% and wakes on SOS
    b0 = client.get("/api/devices/SURVIVOR-02").json()["battery"]["percentage"]
    slp = client.post("/api/network/node-control", json={"node_id": "SURVIVOR-02", "is_powered_on": False, "is_sleeping": True})
    assert slp.status_code == 200
    assert slp.json()["status"] == "sleeping"
    assert client.get("/api/devices/SURVIVOR-02").json()["battery"]["percentage"] == b0 - 1

    # Complete isolation + max_retries=1 -> transitions to FAILED
    main.simulation_state["config"]["max_retries"] = 1
    main.simulation_state["config"]["retry_interval"] = 0.05
    client.post("/api/network/base-station-control", json={"is_online": False})
    # Move SURVIVOR-03 20km away so no peers exist either
    client.put("/api/devices/SURVIVOR-03/position", json={"x": 20000, "y": 20000, "z": 0})
    r3 = client.post("/api/sos/activate", json={"device_id": "SURVIVOR-03", "force_immediate": True}).json()
    for _ in range(20):
        inc3 = client.get("/api/incidents").json()["incidents"][r3["incident_id"]]
        if inc3["status"] == "FAILED":
            break
        time.sleep(0.05)
    assert client.get("/api/incidents").json()["incidents"][r3["incident_id"]]["status"] == "FAILED"


def test_snapshot_versioning_and_validation_bounds(client):
    snap1 = client.get("/api/simulation/snapshot").json()
    v1 = snap1["version"]
    assert len(snap1["devices"]) == 10
    assert snap1["base_station"]["device_id"] == "GATEWAY-001"

    client.put("/api/devices/SURVIVOR-01/position", json={"x": 400, "y": 500, "z": 0})
    snap2 = client.get("/api/simulation/snapshot").json()
    assert snap2["version"] > v1

    assert client.post("/api/network/radius", json={"radius_metres": 10}).status_code == 422
    assert client.put("/api/devices/SURVIVOR-01/position", json={"x": 999999, "y": 0, "z": 0}).status_code == 422
    assert client.get("/api/tiles/99/0/0.png").status_code == 400


def test_team_persistence_cold_start_recovery_and_scenario_clear(client):
    sos = client.post("/api/sos/activate", json={"device_id": "SURVIVOR-01", "force_immediate": True}).json()
    inc_id = sos["incident_id"]
    for _ in range(25):
        inc = client.get("/api/incidents").json()["incidents"][inc_id]
        if inc["delivery_state"] == "RECORDED" and inc["acknowledgement_received"] is True:
            break
        time.sleep(0.08)

    assign_resp = client.post(
        f"/api/incidents/{inc_id}/assign",
        json={"rescue_team_id": "RESCUE-BRAVO"},
    )
    assert assign_resp.status_code == 200
    assert assign_resp.json()["incident"]["rescue_team_id"] == "RESCUE-BRAVO"

    # Simulate serverless cold start: wipe in-memory topology/incidents while keeping SQLite
    main.simulation_state["devices"] = {}
    main.simulation_state["incidents"] = {}
    snap = client.get("/api/simulation/snapshot").json()
    assert inc_id in snap["incidents"]
    assert snap["incidents"][inc_id]["rescue_team_id"] == "RESCUE-BRAVO"

    # Switching scenarios clears old incidents cleanly
    client.post("/api/scenarios/load?scenario_name=earthquake")
    assert client.get("/api/incidents").json()["incidents"] == {}


def test_reverse_ack_blocked_and_continuous_radio_battery_drain(client):
    # Power off SURVIVOR-02 and place it just before ACK: verify radio TX drains battery
    b_start = client.get("/api/devices/SURVIVOR-01").json()["battery"]["percentage"]
    r1 = client.post("/api/sos/activate", json={"device_id": "SURVIVOR-01", "force_immediate": True}).json()
    assert client.get("/api/devices/SURVIVOR-01").json()["battery"]["percentage"] < b_start

    # Sever return path immediately while SURVIVOR-06 is transmitting through SURVIVOR-05
    r6 = client.post("/api/sos/activate", json={"device_id": "SURVIVOR-06", "force_immediate": True}).json()
    iid6 = r6["incident_id"]
    for _ in range(25):
        if client.get("/api/incidents").json()["incidents"][iid6]["delivery_state"] == "RECORDED":
            break
        time.sleep(0.05)

    # Cut SURVIVOR-06 offline directly and verify reverse ACK detects blocked return path
    pkt6 = main.simulation_state["packets"][r6["packet_id"]]
    dev6 = next(d for d in main.simulation_state["devices"].values() if d.device_id == "SURVIVOR-06")
    client.post("/api/network/node-control", json={"node_id": "SURVIVOR-06", "is_powered_on": False, "is_sleeping": False})
    main.simulation_state["incidents"][iid6]["acknowledgement_received"] = False
    import asyncio
    asyncio.run(main._send_acknowledgement_back(pkt6, dev6, ["SURVIVOR-06", "SURVIVOR-05", "GATEWAY-001"], iid6))
    assert client.get("/api/incidents").json()["incidents"][iid6]["acknowledgement_received"] is False
    assert any(e["event_type"] == "ack_return_blocked" for e in client.get("/api/security-events").json()["events"])


def test_vercel_asgi_path_normalization_variants(client):
    import json
    from pathlib import Path

    vercel_cfg = json.loads((Path(__file__).resolve().parents[2] / "vercel.json").read_text(encoding="utf-8"))
    assert vercel_cfg.get("framework") is None
    assert vercel_cfg.get("outputDirectory") == "frontend/dist"
    assert "rewrites" not in vercel_cfg
    routes = vercel_cfg.get("routes", [])
    assert routes[0]["src"] == "^/api/(.+)$"
    assert routes[0]["dest"] == "/api/index.py?__api_path=$1"
    assert {"handle": "filesystem"} in routes

    # 1. Explicit routes destination with __api_path query param
    r1 = client.get("/api/index.py?__api_path=health")
    assert r1.status_code == 200 and r1.json()["status"] == "healthy"

    r1b = client.get("/api/index.py?__api_path=simulation/snapshot")
    assert r1b.status_code == 200 and len(r1b.json()["devices"]) == 10

    r1c = client.get("/api/index.py?__api_path=api/health")
    assert r1c.status_code == 200 and r1c.json()["status"] == "healthy"

    # 2. Preserves real query params while stripping __api_path
    r2 = client.post("/api/index.py?__api_path=scenarios/load&scenario_name=earthquake")
    assert r2.status_code == 200 and r2.json()["scenario_name"] == "earthquake"

    # 3. Prefix-stripped path (/health & /simulation/snapshot without /api)
    r3 = client.get("/health")
    assert r3.status_code == 200 and r3.json()["status"] == "healthy"
    r4 = client.get("/simulation/snapshot")
    assert r4.status_code == 200 and len(r4.json()["devices"]) == 10

    # 4. Header-based rewrite recovery when path becomes /api/index.py
    r5 = client.get("/api/index.py", headers={"x-forwarded-uri": "/api/simulation/snapshot"})
    assert r5.status_code == 200 and len(r5.json()["devices"]) == 10

    r5b = client.get("/api/index.py", headers={"x-vercel-original-url": "https://resqfind.vercel.app/api/simulation/snapshot?v=1"})
    assert r5b.status_code == 200 and len(r5b.json()["devices"]) == 10

    r6 = client.get("/api/index.py", headers={"x-now-route-matches": "1=health"})
    assert r6.status_code == 200 and r6.json()["status"] == "healthy"
