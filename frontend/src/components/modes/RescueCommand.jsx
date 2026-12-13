/* RescueCommand.jsx - Student Engineering Rescue Console */
import { useState } from "react"
import { useSelector, useDispatch } from "react-redux"
import { MapContainer, TileLayer, Marker, Popup, Circle, Polyline } from "react-leaflet"
import "leaflet/dist/leaflet.css"
import { CheckCircle2, Shield, Users } from "lucide-react"
import {
  selectDevices,
  selectBaseStation,
  selectIncidents,
  selectLinks,
  selectCommunicationRadius,
  selectSelectedIncident,
} from "../../store/selectors"
import { setSelectedIncident } from "../../store/slices/simulationSlice"
import {
  acknowledgeIncident,
  assignIncidentTeam,
  resolveIncident,
} from "../../services/simulationService"
import {
  makeGatewayIcon,
  makeRescueTeamIcon,
  makeSurvivorIcon,
} from "../map/AgentIcons"

const BASE_LAT = 52.14
const BASE_LON = -9.52

function posToLatLon(pos) {
  const x = pos?.x ?? 0
  const y = pos?.y ?? 0
  const lat = BASE_LAT + y / 111320.0
  const lon = BASE_LON + x / (111320.0 * Math.cos((BASE_LAT * Math.PI) / 180))
  return [lat, lon]
}

function haversineDistance(lat1, lon1, lat2, lon2) {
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

const IncidentBadge = ({ status }) => {
  const styles = {
    RESOLVED: "bg-green-700 text-white",
    RESCUE_ASSIGNED: "bg-amber-400 text-slate-900",
    ACKNOWLEDGED: "bg-blue-700 text-white",
    RECEIVED: "bg-emerald-600 text-white",
    QUEUED: "bg-orange-500 text-white",
    REJECTED: "bg-red-800 text-white",
    FAILED: "bg-red-800 text-white",
  }
  return (
    <span
      className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase ${
        styles[status] || "bg-red-600 text-white"
      }`}
    >
      {status}
    </span>
  )
}

export const RescueCommand = () => {
  const dispatch = useDispatch()
  const devices = useSelector(selectDevices)
  const baseStation = useSelector(selectBaseStation)
  const incidents = useSelector(selectIncidents)
  const links = useSelector(selectLinks)
  const commRadius = useSelector(selectCommunicationRadius)
  const selectedIncidentId = useSelector(selectSelectedIncident)
  const [teamInput, setTeamInput] = useState("RESCUE-ALPHA")
  const [mapMode, setMapMode] = useState("offline")

  const survivors = Object.values(devices)
    .filter((d) => d.type === "survivor")
    .sort((a, b) => a.device_id.localeCompare(b.device_id))

  const incidentList = Object.values(incidents)
  const baseOnline = baseStation.is_online !== false && baseStation.status === "online"
  const selectedIncident =
    incidents[selectedIncidentId] || incidentList[incidentList.length - 1] || null

  const baseLatLon = posToLatLon(baseStation.position)

  const findNodeLatLon = (deviceId) => {
    if (deviceId === baseStation.device_id || deviceId === baseStation.id) {
      return baseLatLon
    }
    const found = survivors.find((d) => d.device_id === deviceId || d.id === deviceId)
    return posToLatLon(found?.position)
  }

  return (
    <div className="p-4 max-w-[1680px] mx-auto space-y-4">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 space-y-4">
          <div className="map-area overflow-hidden">
            <div className="px-4 py-2 border-b border-slate-200 bg-slate-50 flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-800">Rescue Console — Tactical Map</span>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setMapMode(mapMode === "offline" ? "online" : "offline")}
                  className="btn-tertiary text-[10px] py-0.5 px-2"
                >
                  {mapMode === "offline" ? "Offline Topo (No-Net)" : "Online OSM"}
                </button>
                <span className="font-mono text-slate-700">
                  {baseLatLon[0].toFixed(4)}, {baseLatLon[1].toFixed(4)} ({baseOnline ? "ONLINE" : "OUTAGE"})
                </span>
              </div>
            </div>
            <div className="h-[460px]">
              <MapContainer center={baseLatLon} zoom={12} style={{ height: "100%", width: "100%" }}>
                <TileLayer
                  key={mapMode}
                  url={
                    mapMode === "offline"
                      ? "/api/tiles/{z}/{x}/{y}.png"
                      : "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                  }
                  attribution={
                    mapMode === "offline"
                      ? "RESQFIND Offline Topographic Engine"
                      : "&copy; OpenStreetMap contributors"
                  }
                />

                <Marker position={baseLatLon} icon={makeGatewayIcon(baseOnline)}>
                  <Popup>
                    <strong>Home Base Station ({baseStation.device_id})</strong><br />
                    RPi 4B (4GB) + Wood/Copper Yagi-Uda<br />
                    Status: {baseOnline ? "ONLINE" : "OUTAGE"}
                  </Popup>
                </Marker>

                {baseOnline && (
                  <Circle
                    center={baseLatLon}
                    radius={commRadius}
                    pathOptions={{ color: "#15803d", fillColor: "#22c55e", fillOpacity: 0.08 }}
                  />
                )}

                {survivors.map((dev) => {
                  const pos =
                    dev.gps_fix?.status === "FIX_ACQUIRED" && dev.gps_fix.latitude
                      ? [dev.gps_fix.latitude, dev.gps_fix.longitude]
                      : posToLatLon(dev.position)
                  return (
                    <Marker
                      key={dev.id}
                      position={pos}
                      icon={makeSurvivorIcon(dev.device_id, dev.is_sending_sos, dev.status)}
                    >
                      <Popup>
                        <div className="text-xs">
                          <strong>{dev.device_id}</strong><br />
                          GPS: {dev.gps_fix?.status || "ACQUIRING"}<br />
                          Battery: {dev.battery?.percentage ?? 100}%<br />
                          Status: {dev.status}
                        </div>
                      </Popup>
                    </Marker>
                  )
                })}

                {incidentList
                  .filter((inc) => inc.rescue_team_id && inc.status !== "RESOLVED")
                  .map((inc) => {
                    const dev = survivors.find((d) => d.device_id === inc.device_id)
                    const pos =
                      inc.latitude && inc.longitude
                        ? [inc.latitude + 0.001, inc.longitude + 0.001]
                        : posToLatLon(dev?.position)
                    return (
                      <Marker
                        key={`team-${inc.incident_id}`}
                        position={pos}
                        icon={makeRescueTeamIcon(inc.rescue_team_id)}
                      >
                        <Popup>
                          <strong>{inc.rescue_team_id}</strong><br />
                          Assigned to: {inc.incident_id}
                        </Popup>
                      </Marker>
                    )
                  })}

                {Object.values(links).map((link) => {
                  if (!link.available) return null
                  return (
                    <Polyline
                      key={link.id}
                      positions={[findNodeLatLon(link.sender_id), findNodeLatLon(link.receiver_id)]}
                      pathOptions={{ color: "#15803d", weight: 2, opacity: 0.4, dashArray: "5 5" }}
                    />
                  )
                })}

                {incidentList
                  .filter((inc) => inc.status !== "RESOLVED" && (inc.route_path || []).length >= 2)
                  .map((inc) => (
                    <Polyline
                      key={`rc-anim-${inc.incident_id}`}
                      positions={(inc.route_path || []).map((id) => findNodeLatLon(id))}
                      pathOptions={{
                        color: inc.status === "QUEUED" ? "#2563eb" : "#dc2626",
                        weight: 5,
                        className: "animated-sos-line",
                      }}
                    />
                  ))}
              </MapContainer>
            </div>
          </div>

          <div className="controls-panel">
            <div className="panel-section">
              <h3>Active &amp; Recorded Incidents ({incidentList.length})</h3>
              {incidentList.length === 0 ? (
                <div className="empty-state">
                  No incidents logged yet. Trigger SOS from Hardware Bench or Mesh Testbed.
                </div>
              ) : (
                <div className="space-y-2 max-h-[300px] overflow-y-auto">
                  {incidentList
                    .slice()
                    .reverse()
                    .map((inc) => (
                      <div
                        key={inc.incident_id}
                        onClick={() => dispatch(setSelectedIncident(inc.incident_id))}
                        className={`p-3 rounded border cursor-pointer transition ${
                          selectedIncident?.incident_id === inc.incident_id
                            ? "border-blue-600 bg-blue-50"
                            : "border-slate-200 bg-slate-50"
                        }`}
                      >
                        <div className="flex items-center justify-between mb-1.5">
                          <span className="font-mono text-xs font-bold text-slate-900">
                            {inc.incident_id} • {inc.device_id}
                          </span>
                          <IncidentBadge status={inc.status} />
                        </div>
                        <div className="text-xs text-slate-600 grid grid-cols-2 gap-1">
                          <span>GPS: {inc.gps_status}</span>
                          <span>Battery: {inc.battery_percentage_at_incident ?? 100}%</span>
                          <span>Hops: {inc.hops ?? 0}</span>
                          <span>Team: {inc.rescue_team_id || "Unassigned"}</span>
                        </div>
                        <div className="flex flex-wrap gap-2 mt-2.5">
                          {(inc.status === "RECEIVED" || inc.status === "NEW" || inc.status === "TRANSMITTED") && (
                            <button
                              onClick={(e) => {
                                e.stopPropagation()
                                acknowledgeIncident(inc.incident_id, dispatch)
                              }}
                              className="btn-tertiary flex items-center gap-1"
                            >
                              <Shield size={12} /> Acknowledge
                            </button>
                          )}
                          {inc.status !== "RESOLVED" && (
                            <button
                              onClick={(e) => {
                                e.stopPropagation()
                                assignIncidentTeam(inc.incident_id, teamInput, dispatch)
                              }}
                              className="btn-tertiary flex items-center gap-1"
                            >
                              <Users size={12} /> Assign {teamInput}
                            </button>
                          )}
                          {inc.status !== "RESOLVED" && (
                            <button
                              onClick={(e) => {
                                e.stopPropagation()
                                resolveIncident(inc.incident_id, dispatch)
                              }}
                              className="btn-tertiary flex items-center gap-1"
                            >
                              <CheckCircle2 size={12} /> Resolve
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="lg:col-span-5 space-y-4">
          <div className="details-panel space-y-4">
            <div className="panel-section">
              <h3>Home Base Server Hardware</h3>
              <div className="flex items-center gap-3 p-2.5 rounded bg-slate-50 border border-slate-200">
                <img
                  src="/components/raspberry_pi4.jpg"
                  alt="Raspberry Pi 4B 4GB Gateway"
                  className="w-16 h-12 rounded object-contain bg-white border border-slate-300"
                />
                <div className="text-xs">
                  <div className="font-bold text-slate-900">
                    Raspberry Pi 4B (4GB) + XBee + Wood/Copper Yagi-Uda
                  </div>
                  <div className="text-slate-600">
                    Status: {baseOnline ? "ONLINE (SQLite + WebSocket Active)" : "OFFLINE / OUTAGE"}
                  </div>
                </div>
              </div>
            </div>

            <div className="panel-section">
              <h3>Dispatch Team Identifier</h3>
              <input
                type="text"
                value={teamInput}
                onChange={(e) => setTeamInput(e.target.value)}
                className="control-input"
                placeholder="RESCUE-ALPHA"
              />
            </div>

            <div className="panel-section">
              <h3>Incident Telemetry</h3>
              {!selectedIncident ? (
                <div className="empty-state">Select an incident to inspect telemetry</div>
              ) : (
                <div className="space-y-1.5 text-xs text-slate-700">
                  <div><strong>Incident ID:</strong> {selectedIncident.incident_id}</div>
                  <div><strong>Device ID:</strong> {selectedIncident.device_id}</div>
                  <div><strong>Status:</strong> {selectedIncident.status}</div>
                  <div><strong>Delivery State:</strong> {selectedIncident.delivery_state || selectedIncident.status}</div>
                  <div><strong>Encryption:</strong> {selectedIncident.encryption || "AES-256-GCM"}</div>
                  <div className="font-mono text-[11px] truncate">
                    <strong>Auth Tag:</strong> {selectedIncident.auth_tag || "Verified"}
                  </div>
                  <div><strong>Route Taken:</strong> {selectedIncident.route_taken || "Pending route"}</div>
                  <div><strong>Hop Count:</strong> {selectedIncident.hops ?? 0}</div>
                  <div>
                    <strong>GPS Coordinates:</strong>{" "}
                    {selectedIncident.latitude && selectedIncident.longitude
                      ? `${selectedIncident.latitude.toFixed(6)}, ${selectedIncident.longitude.toFixed(6)}`
                      : "ACQUIRING..."}
                  </div>
                  <div>
                    <strong>Activated:</strong>{" "}
                    {selectedIncident.activation_time
                      ? new Date(selectedIncident.activation_time * 1000).toLocaleTimeString()
                      : "—"}
                  </div>
                </div>
              )}
            </div>

            <div className="panel-section">
              <h3>Haversine Straight-Line Distances</h3>
              {incidentList.length === 0 ? (
                <div className="text-xs text-slate-500">No active incidents to measure.</div>
              ) : (
                <div className="space-y-2">
                  {incidentList.map((inc) => {
                    const dev = survivors.find((d) => d.device_id === inc.device_id)
                    const [lat, lon] =
                      inc.latitude && inc.longitude
                        ? [inc.latitude, inc.longitude]
                        : posToLatLon(dev?.position)
                    const dist = haversineDistance(baseLatLon[0], baseLatLon[1], lat, lon)
                    return (
                      <div key={inc.incident_id} className="distance-calculation">
                        <strong>{inc.incident_id}</strong> ({inc.device_id}):{" "}
                        <span className="text-blue-700 font-mono font-semibold">
                          {(dist / 1000).toFixed(2)} km ({dist.toFixed(0)} m)
                        </span>{" "}
                        from Gateway
                      </div>
                    )
                  })}
                </div>
              )}
            </div>

            <div className="panel-section">
              <h3>10-Survivor Peer Mesh Health</h3>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="distance-calculation">
                  Active Links: <strong>{Object.values(links).filter((l) => l.available).length}</strong>
                </div>
                <div className="distance-calculation">
                  Survivor Units: <strong>{survivors.length}</strong>
                </div>
                <div className="distance-calculation">
                  Online Units: <strong>{survivors.filter((d) => d.status === "online").length}</strong>
                </div>
                <div className="distance-calculation">
                  Active SOS: <strong>{survivors.filter((d) => d.is_sending_sos).length}</strong>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <footer className="mode-footer">
        RESQFIND Capstone Hardware Prototype — Peer-to-Peer Survivor DigiMesh &amp; Raspberry Pi 4B Base Server
      </footer>
    </div>
  )
}

export default RescueCommand
