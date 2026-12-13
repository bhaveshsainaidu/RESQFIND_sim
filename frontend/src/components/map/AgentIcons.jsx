/* AgentIcons.jsx - Clean Engineering Tactical Icons for Leaflet Maps (XSS-safe) */
import L from "leaflet"
import { escapeHtml } from "../../utils/simulationHelpers"

export function makeGatewayIcon(isOnline = true) {
  const stroke = isOnline ? "#15803d" : "#dc2626"
  const bg = isOnline ? "#f0fdf4" : "#fef2f2"
  const statusText = escapeHtml(isOnline ? "RPi4 HOME SERVER" : "SERVER OUTAGE")
  return L.divIcon({
    className: "",
    iconSize: [72, 54],
    iconAnchor: [36, 26],
    html: `
      <div style="display:flex;flex-direction:column;align-items:center;">
        <div style="width:40px;height:40px;border-radius:6px;background:${bg};border:2px solid ${stroke};box-shadow:0 2px 6px rgba(15,23,42,0.25);display:flex;align-items:center;justify-content:center;">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="${stroke}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M3 10L12 3l9 7v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V10z" fill="${stroke}18"/>
            <rect x="8" y="13" width="8" height="5" rx="1"/>
            <line x1="12" y1="3" x2="12" y2="0.5"/>
            <line x1="7" y1="1.5" x2="17" y2="1.5" stroke="#b45309"/>
          </svg>
        </div>
        <span style="margin-top:2px;padding:1px 5px;border-radius:3px;background:#ffffff;color:#0f172a;font-family:monospace;font-size:8px;font-weight:700;border:1px solid ${stroke};white-space:nowrap;">${statusText}</span>
      </div>`,
  })
}

export function makeSurvivorIcon(deviceId, isSOS = false, status = "online") {
  const color = status !== "online" ? "#64748b" : isSOS ? "#dc2626" : "#ea580c"
  const bg = isSOS ? "#fef2f2" : "#ffffff"
  const safeLabel = escapeHtml(String(deviceId || "NODE").replace("SURVIVOR-", "S"))
  const prefix = isSOS ? "SOS " : ""
  return L.divIcon({
    className: "",
    iconSize: [58, 50],
    iconAnchor: [29, 25],
    html: `
      <div style="display:flex;flex-direction:column;align-items:center;">
        <div style="width:34px;height:34px;border-radius:9999px;background:${bg};border:2px solid ${color};box-shadow:0 2px 6px rgba(15,23,42,0.22);display:flex;align-items:center;justify-content:center;">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="12" cy="6" r="3" fill="${color}22"/>
            <path d="M7 21v-5a3 3 0 0 1 3-3h4a3 3 0 0 1 3 3v5"/>
            <path d="M18 8l2-2m-2-3l3-1" stroke="#1d4ed8"/>
          </svg>
        </div>
        <span style="margin-top:2px;padding:1px 4px;border-radius:3px;background:#ffffff;color:#0f172a;font-family:monospace;font-size:8px;font-weight:700;border:1px solid ${color};white-space:nowrap;">${prefix}${safeLabel}</span>
      </div>`,
  })
}

export function makeRescueTeamIcon(teamId) {
  const safeTeam = escapeHtml(teamId || "RESCUE")
  return L.divIcon({
    className: "",
    iconSize: [58, 46],
    iconAnchor: [29, 23],
    html: `
      <div style="display:flex;flex-direction:column;align-items:center;">
        <div style="width:32px;height:32px;border-radius:6px;background:#1d4ed8;border:2px solid #ffffff;box-shadow:0 2px 6px rgba(15,23,42,0.3);display:flex;align-items:center;justify-content:center;">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M12 2l7 4v6c0 5-3.5 9-7 10-3.5-1-7-5-7-10V6l7-4z"/>
            <path d="M12 8v6m-3-3h6"/>
          </svg>
        </div>
        <span style="margin-top:2px;padding:1px 4px;border-radius:3px;background:#1d4ed8;color:#fff;font-family:monospace;font-size:8px;font-weight:700;white-space:nowrap;">${safeTeam}</span>
      </div>`,
  })
}
