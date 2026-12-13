import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

import {
  distMetres,
  escapeHtml,
  haversineDistance,
  isHealthyBackendPayload,
  isIncidentRouteAnimating,
  latLonToPos,
  posToLatLon,
  shouldApplySnapshot,
} from "../src/utils/simulationHelpers.js"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const FRONTEND_DIR = path.resolve(__dirname, "..")

test("escapeHtml neutralizes XSS payloads in map markers", () => {
  const payload = `<img src=x onerror="alert('xss')">&`
  const escaped = escapeHtml(payload)
  assert.equal(escaped.includes("<"), false)
  assert.equal(escaped.includes(">"), false)
  assert.equal(escaped.includes('"'), false)
  assert.equal(escaped.includes("'"), false)
  assert.equal(escaped, "&lt;img src=x onerror=&quot;alert(&#39;xss&#39;)&quot;&gt;&amp;")
})

test("shouldApplySnapshot skips unchanged version unless forced", () => {
  assert.equal(shouldApplySnapshot(null, 1, false), true)
  assert.equal(shouldApplySnapshot(12, 12, false), false)
  assert.equal(shouldApplySnapshot(12, 13, false), true)
  assert.equal(shouldApplySnapshot(12, 12, true), true)
})

test("isIncidentRouteAnimating halts after completion grace window or resolution", () => {
  const now = 1700000100
  assert.equal(
    isIncidentRouteAnimating({ status: "TRANSMITTED", delivery_state: "TRANSMITTED" }, now),
    true
  )
  assert.equal(
    isIncidentRouteAnimating(
      { status: "RECEIVED", delivery_state: "RECORDED", recorded_time: now - 1.0 },
      now
    ),
    true
  )
  assert.equal(
    isIncidentRouteAnimating(
      { status: "RECEIVED", delivery_state: "RECORDED", recorded_time: now - 6.0 },
      now
    ),
    false
  )
  assert.equal(
    isIncidentRouteAnimating({ status: "RESOLVED", delivery_state: "RECORDED" }, now),
    false
  )
})

test("coordinate transforms & geo distance round-trip within tolerance", () => {
  const origin = { x: 2400, y: -1500 }
  const [lat, lon] = posToLatLon(origin)
  const back = latLonToPos(lat, lon)
  assert.ok(Math.abs(back.x - origin.x) <= 2)
  assert.ok(Math.abs(back.y - origin.y) <= 2)
  assert.equal(distMetres({ x: 0, y: 0 }, { x: 3000, y: 4000 }), 5000)

  const [lat0, lon0] = posToLatLon({ x: 0, y: 0 })
  const [lat1, lon1] = posToLatLon({ x: 3000, y: 0 })
  const geoDist = haversineDistance(lat0, lon0, lat1, lon1)
  assert.ok(Math.abs(geoDist - 3000) < 10)
})

test("map markers escape HTML and sync service uses unified snapshot", () => {
  const iconsSrc = fs.readFileSync(
    path.join(FRONTEND_DIR, "src/components/map/AgentIcons.jsx"),
    "utf8"
  )
  assert.match(iconsSrc, /escapeHtml/)

  const syncSrc = fs.readFileSync(
    path.join(FRONTEND_DIR, "src/services/simulationService.jsx"),
    "utf8"
  )
  assert.match(syncSrc, /\/simulation\/snapshot/)
  assert.match(syncSrc, /shouldApplySnapshot/)
})

test("all 7 hardware photographs referenced by 3D models exist locally", () => {
  const expectedImages = [
    "teensy41.jpg",
    "xbee.jpg",
    "gps_neom8n.jpg",
    "oled_ssd1306.png",
    "lipo_battery.jpg",
    "sos_button.jpg",
    "raspberry_pi4.jpg",
  ]
  for (const name of expectedImages) {
    const p = path.join(FRONTEND_DIR, "public/components", name)
    assert.equal(fs.existsSync(p), true, `Missing component photo: ${name}`)
  }
})

test("health payload validation rejects HTML/error responses and requires healthy status", () => {
  assert.equal(isHealthyBackendPayload({ status: "healthy" }), true)
  assert.equal(isHealthyBackendPayload({ status: "error" }), false)
  assert.equal(isHealthyBackendPayload(null), false)
  assert.equal(isHealthyBackendPayload("<html>index</html>"), false)
})

test("Vercel api/index.py supports standalone import without package context", () => {
  const apiIndex = fs.readFileSync(path.resolve(FRONTEND_DIR, "../api/index.py"), "utf8")
  assert.match(apiIndex, /importlib\.import_module/)
  assert.match(apiIndex, /_engine/)
})
