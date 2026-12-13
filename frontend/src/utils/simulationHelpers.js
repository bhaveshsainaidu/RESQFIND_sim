/* simulationHelpers.js - Shared geo conversions, HTML escaping, and sync utilities */

export const BASE_LAT = 52.14
export const BASE_LON = -9.52

const HTML_ESCAPE_MAP = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
}

export function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => HTML_ESCAPE_MAP[ch])
}

export function posToLatLon(pos) {
  const x = pos?.x ?? 0
  const y = pos?.y ?? 0
  const lat = BASE_LAT + y / 111320.0
  const lon = BASE_LON + x / (111320.0 * Math.cos((BASE_LAT * Math.PI) / 180))
  return [lat, lon]
}

export function latLonToPos(lat, lon) {
  const y = Math.round((lat - BASE_LAT) * 111320.0)
  const x = Math.round((lon - BASE_LON) * (111320.0 * Math.cos((BASE_LAT * Math.PI) / 180)))
  return { x, y }
}

export function distMetres(p1, p2) {
  const dx = (p1?.x ?? 0) - (p2?.x ?? 0)
  const dy = (p1?.y ?? 0) - (p2?.y ?? 0)
  return Math.sqrt(dx * dx + dy * dy)
}

export function haversineDistance(lat1, lon1, lat2, lon2) {
  if (!lat1 && !lon1 && !lat2 && !lon2) return 0
  const R = 6371e3
  const p1 = (lat1 * Math.PI) / 180
  const p2 = (lat2 * Math.PI) / 180
  const dp = ((lat2 - lat1) * Math.PI) / 180
  const dl = ((lon2 - lon1) * Math.PI) / 180
  const a =
    Math.sin(dp / 2) * Math.sin(dp / 2) +
    Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) * Math.sin(dl / 2)
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
  return R * c
}

export function shouldApplySnapshot(prevVersion, nextVersion, force = false) {
  if (force || prevVersion === null || prevVersion === undefined) return true
  if (nextVersion === null || nextVersion === undefined) return true
  return Number(nextVersion) !== Number(prevVersion)
}

export function isHealthyBackendPayload(payload) {
  return Boolean(
    payload &&
      typeof payload === "object" &&
      payload.status === "healthy"
  )
}

export function isIncidentRouteAnimating(incident, nowSeconds = Date.now() / 1000) {
  if (!incident) return false
  if (incident.status === "RESOLVED" || incident.status === "REJECTED" || incident.status === "FAILED") {
    return false
  }
  if (incident.delivery_state !== "RECORDED") {
    return true
  }
  if (incident.recorded_time && nowSeconds - Number(incident.recorded_time) <= 3.5) {
    return true
  }
  return false
}
