/* NetworkSimulator.jsx - 10 Draggable Survivor Mesh Testbed (Student Engineering Workbench) */
import { useEffect, useRef, useState } from "react"
import { useSelector, useDispatch } from "react-redux"
import { Canvas } from "@react-three/fiber"
import { Line, OrbitControls } from "@react-three/drei"
import { MapContainer, TileLayer, Marker, Popup, Circle, Polyline } from "react-leaflet"
import "leaflet/dist/leaflet.css"
import { AlertTriangle, ShieldAlert, Radio, RefreshCw, Server, ServerOff, Move } from "lucide-react"
import {
  selectDevices,
  selectBaseStation,
  selectLinks,
  selectIncidents,
  selectCommunicationRadius,
  selectScenarioId,
  selectMessages,
  selectSecurityEvents,
  selectSelectedDevice,
} from "../../store/selectors"
import { setSelectedDevice } from "../../store/slices/simulationSlice"
import {
  activateMultiSOS,
  activateSOS,
  loadPresetScenario,
  setBaseStationOnline,
  setNodePower,
  testReplayProtection,
  updateCommunicationRadius,
  updateDevicePosition,
} from "../../services/simulationService"
import {
  AnimatedPacket3D,
  BaseStationBuilding3D,
  SurvivorPerson3D,
} from "../../components3d/MeshAgents"
import { makeGatewayIcon, makeSurvivorIcon } from "../map/AgentIcons"
import {
  BASE_LAT,
  BASE_LON,
  distMetres,
  isIncidentRouteAnimating,
  latLonToPos,
  posToLatLon,
} from "../../utils/simulationHelpers"

const SCALE_3D = 500

export const NetworkSimulator = () => {
  const dispatch = useDispatch()
  const devices = useSelector(selectDevices)
  const baseStation = useSelector(selectBaseStation)
  const links = useSelector(selectLinks)
  const incidents = useSelector(selectIncidents)
  const commRadius = useSelector(selectCommunicationRadius)
  const scenarioId = useSelector(selectScenarioId)
  const messages = useSelector(selectMessages)
  const securityEvents = useSelector(selectSecurityEvents)
  const selectedDeviceId = useSelector(selectSelectedDevice)

  const [simulateTamper, setSimulateTamper] = useState(false)
  const [showPeerRadii, setShowPeerRadii] = useState(true)
  const [mapMode, setMapMode] = useState("offline")
  const [statusMessage, setStatusMessage] = useState("")
  const [radiusDraft, setRadiusDraft] = useState(null)
  const [posDrafts, setPosDrafts] = useState({})
  const debounceTimersRef = useRef({})

  useEffect(() => {
    setRadiusDraft(null)
  }, [commRadius])

  useEffect(() => {
    const timers = debounceTimersRef.current
    return () => Object.values(timers).forEach((t) => clearTimeout(t))
  }, [])

  const effectiveRadius = radiusDraft ?? commRadius

  const scheduleDebounced = (key, fn, waitMs = 120) => {
    if (debounceTimersRef.current[key]) {
      clearTimeout(debounceTimersRef.current[key])
    }
    debounceTimersRef.current[key] = setTimeout(() => {
      delete debounceTimersRef.current[key]
      fn()
    }, waitMs)
  }

  const getNodePos = (dev) => posDrafts[dev.device_id] || dev.position || { x: 0, y: 0, z: 0 }

  const handleSliderPosition = (dev, axis, value) => {
    const current = getNodePos(dev)
    const nextPos = { ...current, [axis]: Number(value) }
    setPosDrafts((prev) => ({ ...prev, [dev.device_id]: nextPos }))
    scheduleDebounced(`pos-${dev.device_id}`, async () => {
      await updateDevicePosition(dev.device_id, nextPos.x, nextPos.y, 0, dispatch)
      setPosDrafts((prev) => {
        const copy = { ...prev }
        delete copy[dev.device_id]
        return copy
      })
    })
  }

  const handleRadiusSlider = (val) => {
    const num = Number(val)
    setRadiusDraft(num)
    scheduleDebounced("radius", () => updateCommunicationRadius(num, dispatch))
  }

  const survivors = Object.values(devices)
    .filter((d) => d.type === "survivor")
    .sort((a, b) => a.device_id.localeCompare(b.device_id))

  const selectedDev =
    survivors.find((d) => d.device_id === selectedDeviceId) || survivors[0] || null

  const baseOnline = baseStation.is_online !== false && baseStation.status === "online"

  const bufferedNodeSet = new Set(
    Object.values(incidents)
      .filter((i) => i.status === "QUEUED" && i.buffered_at_node)
      .map((i) => i.buffered_at_node)
  )

  const activeIncidents = Object.values(incidents).filter((i) => i.status !== "RESOLVED")
  const nowSec = Date.now() / 1000
  const activeHops = messages.filter((m) => m.active_hop_from && m.active_hop_to)

  // Aim Home Server Yagi-Uda toward selected or latest SOS survivor
  const aimTarget = survivors.find((d) => d.is_sending_sos) || selectedDev
  const yagiAimAngle = aimTarget
    ? Math.atan2(
        (aimTarget.position?.y ?? 0) - (baseStation.position?.y ?? 0),
        (aimTarget.position?.x ?? 0) - (baseStation.position?.x ?? 0)
      )
    : 0.6

  const findNodePosition = (deviceId) => {
    if (deviceId === baseStation.device_id || deviceId === baseStation.id) {
      return baseStation.position || { x: 0, y: 0, z: 0 }
    }
    const found = survivors.find((d) => d.device_id === deviceId || d.id === deviceId)
    return found?.position || { x: 0, y: 0, z: 0 }
  }

  const handleToggleBaseServer = async () => {
    const nextOnline = !baseOnline
    await setBaseStationOnline(nextOnline, dispatch)
    setStatusMessage(
      nextOnline
        ? "Home Base Server ONLINE — buffered survivor mesh packets will flush automatically."
        : "Home Base Server OUTAGE — survivor nodes will store-and-forward via reachable peer survivors."
    )
  }

  const handleSOS = async (deviceId) => {
    setStatusMessage(`Transmitting ${simulateTamper ? "TAMPERED " : ""}SOS from ${deviceId}...`)
    const res = await activateSOS(deviceId, { forceImmediate: true, simulateTamper }, dispatch)
    if (res.success) {
      setStatusMessage(
        `${deviceId}: ${res.data.delivery_state} (${res.data.incident_id}) | GPS ${res.data.gps_status}`
      )
    } else {
      setStatusMessage(res.error || "SOS failed")
    }
  }

  const handleReplayTest = async () => {
    const latest = messages[messages.length - 1]
    if (!latest) {
      setStatusMessage("Send an SOS packet first to test replay protection.")
      return
    }
    const res = await testReplayProtection(latest.id, dispatch)
    if (res.success) {
      setStatusMessage(
        res.data.accepted
          ? "Replay accepted (unexpected)"
          : `Replay blocked by gateway: ${res.data.reason}`
      )
    }
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 p-4 max-w-[1680px] mx-auto">
      {/* Left Controls Panel */}
      <aside className="lg:col-span-4 xl:col-span-3 controls-panel space-y-4">
        <div className="panel-section">
          <h3>Home Base Server &amp; Digi XBee Range</h3>
          <button
            onClick={handleToggleBaseServer}
            className={`w-full mb-3 py-2 px-3 rounded text-xs font-bold flex items-center justify-center gap-2 border transition ${
              baseOnline
                ? "bg-green-50 border-green-600 text-green-900 hover:bg-red-50 hover:border-red-600 hover:text-red-900"
                : "bg-red-600 border-red-700 text-white"
            }`}
          >
            {baseOnline ? <Server size={14} /> : <ServerOff size={14} />}
            <span>{baseOnline ? "RPi4 HOME SERVER: ONLINE" : "HOME SERVER: OUTAGE (Restore)"}</span>
          </button>

          <div className="control-group">
            <label className="control-label">Mesh Scenario (10 Survivors, No Relays)</label>
            <select
              className="control-input"
              value={scenarioId || "kerry_flood"}
              onChange={async (e) => {
                await loadPresetScenario(e.target.value, dispatch)
                setStatusMessage(`Loaded ${e.target.value} (10 survivor peer mesh)`)
              }}
            >
              <option value="kerry_flood">Kerry Flood (10 Survivors, 3 km)</option>
              <option value="earthquake">Urban Earthquake (2.2 km)</option>
              <option value="custom">Custom Drag-and-Drop Topology</option>
            </select>
          </div>

          <div className="control-group">
            <label className="control-label flex justify-between">
              <span>XBee Antenna Radius</span>
              <span className="font-mono text-blue-700">{(effectiveRadius / 1000).toFixed(2)} km ({effectiveRadius} m)</span>
            </label>
            <input
              type="range"
              min="500"
              max="10000"
              step="100"
              value={effectiveRadius}
              onChange={(e) => handleRadiusSlider(e.target.value)}
              className="w-full accent-blue-700"
            />
            <div className="grid grid-cols-3 gap-1.5 mt-1.5">
              {[
                { label: "1.6 km 2.4G", val: 1600 },
                { label: "3.0 km XBee", val: 3000 },
                { label: "6.5 km 900HP", val: 6500 },
              ].map((p) => (
                <button
                  key={p.val}
                  onClick={() => updateCommunicationRadius(p.val, dispatch)}
                  className={`btn-tertiary text-[10px] py-1 ${
                    commRadius === p.val ? "border-blue-700 bg-blue-50 text-blue-800 font-bold" : ""
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={showPeerRadii}
              onChange={(e) => setShowPeerRadii(e.target.checked)}
              className="accent-blue-700"
            />
            <span>Show All 10 Survivor Radii</span>
          </label>
        </div>

        {/* Selected Survivor Quick Controls */}
        {selectedDev && (
          <div className="panel-section">
            <h3>Selected: {selectedDev.device_id}</h3>
            <div className="p-2.5 rounded bg-slate-50 border border-slate-300 space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-600">Dist to Home Server:</span>
                <span className="font-mono font-bold text-slate-900">
                  {(distMetres(selectedDev.position, baseStation.position) / 1000).toFixed(2)} km
                </span>
              </div>
              <div className="text-[11px] font-mono">
                {distMetres(selectedDev.position, baseStation.position) <= commRadius ? (
                  <span className="text-green-700 font-semibold">INSIDE RADIUS — Direct Home Server Link</span>
                ) : (
                  <span className="text-amber-700 font-semibold">OUTSIDE RADIUS — Multi-Hop Peer Mesh</span>
                )}
              </div>
              <button
                onClick={() => handleSOS(selectedDev.device_id)}
                disabled={selectedDev.status === "powered_off"}
                className="sos-button text-sm py-2 mb-0 flex items-center justify-center gap-2 disabled:opacity-40"
              >
                <AlertTriangle size={15} />
                <span>ACTIVATE SOS ({selectedDev.device_id})</span>
              </button>
              <button
                onClick={async () => {
                  const targets = survivors.filter((s) => s.status === "online").slice(4, 7).map((s) => s.device_id)
                  const list = targets.length ? targets : ["SURVIVOR-05", "SURVIVOR-06", "SURVIVOR-07"]
                  setStatusMessage(`Concurrent multi-SOS dispatched: ${list.join(", ")}`)
                  await activateMultiSOS(list, dispatch)
                }}
                className="control-btn w-full py-1.5 font-semibold text-amber-800 border-amber-400 bg-amber-50 hover:bg-amber-100"
              >
                Concurrent Multi-SOS (S05 + S06 + S07)
              </button>
              <label className="flex items-center gap-2 text-[11px] text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={simulateTamper}
                  onChange={(e) => setSimulateTamper(e.target.checked)}
                  className="accent-red-600"
                />
                <span>Simulate Tampered Ciphertext</span>
              </label>
              <button
                onClick={handleReplayTest}
                className="control-btn w-full py-1.5 flex items-center justify-center gap-1.5"
              >
                <ShieldAlert size={13} />
                <span>Test Replay Protection</span>
              </button>
            </div>
            {statusMessage && (
              <div className="mt-2 p-2 rounded bg-slate-100 border border-slate-300 text-[11px] font-mono text-slate-800">
                {statusMessage}
              </div>
            )}
          </div>
        )}

        {/* 10 Survivor List */}
        <div className="panel-section">
          <h3>10 Survivor Mesh Nodes (TX/RX)</h3>
          <div className="space-y-2 max-h-[320px] overflow-y-auto pr-1">
            {survivors.map((dev) => {
              const distKm = (distMetres(dev.position, baseStation.position) / 1000).toFixed(2)
              const isSelected = selectedDev?.device_id === dev.device_id
              return (
                <div
                  key={dev.id}
                  onClick={() => dispatch(setSelectedDevice(dev.device_id))}
                  className={`p-2 rounded border cursor-pointer space-y-1.5 ${
                    isSelected
                      ? "border-blue-600 bg-blue-50"
                      : "border-slate-200 bg-slate-50"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs font-semibold text-slate-900">
                      {dev.device_id} <span className="text-slate-500">({distKm}km)</span>
                    </span>
                    <span className={`node-status ${dev.status}`}>{dev.status}</span>
                  </div>
                  <div className="flex gap-1">
                    <button
                      onClick={(e) => {
                        e.stopPropagation()
                        handleSOS(dev.device_id)
                      }}
                      disabled={dev.status === "powered_off"}
                      className="btn-tertiary flex-1 text-red-700 border-red-300"
                    >
                      SOS
                    </button>
                    <button
                      onClick={(e) => {
                        e.stopPropagation()
                        setNodePower(dev.device_id, true, false, dispatch)
                      }}
                      className="btn-tertiary flex-1"
                    >
                      On
                    </button>
                    <button
                      onClick={(e) => {
                        e.stopPropagation()
                        setNodePower(dev.device_id, false, true, dispatch)
                      }}
                      className="btn-tertiary flex-1"
                    >
                      Sleep
                    </button>
                    <button
                      onClick={(e) => {
                        e.stopPropagation()
                        setNodePower(dev.device_id, false, false, dispatch)
                      }}
                      className="btn-tertiary flex-1"
                    >
                      Off
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 text-[10px] text-slate-600">
                    <label>
                      X: {Math.round(getNodePos(dev).x ?? 0)}m
                      <input
                        type="range"
                        min="-7000"
                        max="7000"
                        step="100"
                        value={getNodePos(dev).x ?? 0}
                        onChange={(e) => handleSliderPosition(dev, "x", e.target.value)}
                        className="w-full accent-blue-700"
                      />
                    </label>
                    <label>
                      Y: {Math.round(getNodePos(dev).y ?? 0)}m
                      <input
                        type="range"
                        min="-7000"
                        max="7000"
                        step="100"
                        value={getNodePos(dev).y ?? 0}
                        onChange={(e) => handleSliderPosition(dev, "y", e.target.value)}
                        className="w-full accent-blue-700"
                      />
                    </label>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      </aside>

      {/* Main Right Area */}
      <main className="lg:col-span-8 xl:col-span-9 space-y-4">
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          {/* Draggable Map */}
          <div className="bg-white border border-slate-300 rounded-md overflow-hidden shadow-sm">
            <div className="px-4 py-2 border-b border-slate-200 bg-slate-50 flex items-center justify-between text-xs">
              <span className="font-semibold flex items-center gap-1.5 text-slate-800">
                <Move size={14} className="text-blue-700" /> Drag Any of the 10 Survivors on Map
              </span>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setMapMode(mapMode === "offline" ? "online" : "offline")}
                  className="btn-tertiary text-[10px] py-0.5 px-2"
                >
                  {mapMode === "offline" ? "Offline Topo (No-Net)" : "Online OSM"}
                </button>
                <span className="font-mono text-blue-700 font-semibold">
                  {(commRadius / 1000).toFixed(1)} km
                </span>
              </div>
            </div>
            <div className="h-[420px]">
              <MapContainer center={[BASE_LAT, BASE_LON]} zoom={12} style={{ height: "100%", width: "100%" }}>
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

                <Marker position={posToLatLon(baseStation.position)} icon={makeGatewayIcon(baseOnline)}>
                  <Popup>
                    <strong>{baseStation.device_id}</strong> (RPi 4B + Wood/Copper Yagi-Uda)<br />
                    Status: {baseOnline ? "ONLINE" : "OUTAGE"}
                  </Popup>
                </Marker>

                {baseOnline && (
                  <Circle
                    center={posToLatLon(baseStation.position)}
                    radius={commRadius}
                    pathOptions={{ color: "#15803d", fillColor: "#22c55e", fillOpacity: 0.08, weight: 2 }}
                  />
                )}

                {showPeerRadii &&
                  survivors.map((dev) => {
                    if (dev.status !== "online") return null
                    const isSel = selectedDev?.device_id === dev.device_id
                    return (
                      <Circle
                        key={`rad-${dev.id}`}
                        center={posToLatLon(dev.position)}
                        radius={commRadius}
                        pathOptions={{
                          color: dev.is_sending_sos ? "#dc2626" : isSel ? "#2563eb" : "#d97706",
                          weight: isSel || dev.is_sending_sos ? 1.5 : 0.9,
                          dashArray: "4 6",
                          fillOpacity: isSel ? 0.05 : 0.015,
                        }}
                      />
                    )
                  })}

                {Object.values(links).map((link) => {
                  if (!link.available) return null
                  return (
                    <Polyline
                      key={link.id}
                      positions={[
                        posToLatLon(findNodePosition(link.sender_id)),
                        posToLatLon(findNodePosition(link.receiver_id)),
                      ]}
                      pathOptions={{
                        color: link.quality > 0.6 ? "#15803d" : "#d97706",
                        weight: 2,
                        opacity: 0.45,
                        dashArray: "5 5",
                      }}
                    />
                  )
                })}

                {activeIncidents.map((inc) => {
                  const path = inc.route_path || []
                  if (path.length < 2) return null
                  const animating = isIncidentRouteAnimating(inc, nowSec)
                  return (
                    <Polyline
                      key={`anim-route-${inc.incident_id}`}
                      positions={path.map((nodeId) => posToLatLon(findNodePosition(nodeId)))}
                      pathOptions={{
                        color: inc.status === "QUEUED" ? "#2563eb" : animating ? "#dc2626" : "#15803d",
                        weight: animating ? 5 : 3.5,
                        opacity: animating ? 0.95 : 0.7,
                        className: animating ? "animated-sos-line" : "",
                      }}
                    />
                  )
                })}

                {activeHops.map((pkt) => (
                  <Polyline
                    key={`map-hop-${pkt.id}`}
                    positions={[
                      posToLatLon(findNodePosition(pkt.active_hop_from)),
                      posToLatLon(findNodePosition(pkt.active_hop_to)),
                    ]}
                    pathOptions={{
                      color: "#ea580c",
                      weight: 6,
                      className: "animated-sos-line",
                    }}
                  />
                ))}

                {survivors.map((dev) => {
                  const pos = posToLatLon(dev.position)
                  const distKm = (distMetres(dev.position, baseStation.position) / 1000).toFixed(2)
                  return (
                    <Marker
                      key={dev.id}
                      position={pos}
                      draggable={true}
                      icon={makeSurvivorIcon(dev.device_id, dev.is_sending_sos, dev.status)}
                      eventHandlers={{
                        click: () => dispatch(setSelectedDevice(dev.device_id)),
                        dragend: (e) => {
                          const ll = e.target.getLatLng()
                          const { x, y } = latLonToPos(ll.lat, ll.lng)
                          dispatch(setSelectedDevice(dev.device_id))
                          updateDevicePosition(dev.device_id, x, y, 0, dispatch)
                          setStatusMessage(`Moved ${dev.device_id} to (${x}m, ${y}m)`)
                        },
                      }}
                    >
                      <Popup>
                        <div className="text-xs">
                          <strong>{dev.device_id}</strong> (Drag on map)<br />
                          Dist to Home Server: {distKm} km<br />
                          Status: {dev.status}<br />
                          GPS: {dev.gps_fix?.status || "ACQUIRING"}
                        </div>
                      </Popup>
                    </Marker>
                  )
                })}
              </MapContainer>
            </div>
          </div>

          {/* 3D Field Mesh */}
          <div className="bg-white border border-slate-300 rounded-md overflow-hidden shadow-sm">
            <div className="px-4 py-2 border-b border-slate-200 bg-slate-50 flex items-center justify-between text-xs">
              <span className="font-semibold flex items-center gap-1.5 text-slate-800">
                <Radio size={14} className="text-blue-700" /> 3D Field Mesh (RPi4 Yagi + 10 Nodes)
              </span>
              <span className="font-mono text-slate-600">
                Active Links: {Object.values(links).filter((l) => l.available).length}
              </span>
            </div>
            <div className="h-[420px]">
              <Canvas camera={{ position: [0, -18, 15], fov: 46 }} gl={{ antialias: true }}>
                <color attach="background" args={["#dce4ee"]} />
                <ambientLight intensity={0.95} />
                <directionalLight position={[12, -10, 18]} intensity={1.25} />

                <gridHelper args={[30, 30, "#94a3b8", "#cbd5e1"]} rotation={[Math.PI / 2, 0, 0]} />

                <BaseStationBuilding3D
                  position={[
                    (baseStation.position?.x ?? 0) / SCALE_3D,
                    (baseStation.position?.y ?? 0) / SCALE_3D,
                    0,
                  ]}
                  isOnline={baseOnline}
                  deviceId={baseStation.device_id}
                  aimAngle={yagiAimAngle}
                />

                {survivors.map((dev) => (
                  <SurvivorPerson3D
                    key={dev.id}
                    position={[
                      (dev.position?.x ?? 0) / SCALE_3D,
                      (dev.position?.y ?? 0) / SCALE_3D,
                      0,
                    ]}
                    deviceId={dev.device_id}
                    status={dev.status}
                    isSendingSOS={dev.is_sending_sos}
                    hasBuffered={bufferedNodeSet.has(dev.device_id)}
                    isSelected={selectedDev?.device_id === dev.device_id}
                  />
                ))}

                {Object.values(links).map((link) => {
                  if (!link.available) return null
                  const p1 = findNodePosition(link.sender_id)
                  const p2 = findNodePosition(link.receiver_id)
                  return (
                    <Line
                      key={link.id}
                      points={[
                        [p1.x / SCALE_3D, p1.y / SCALE_3D, 0.85],
                        [p2.x / SCALE_3D, p2.y / SCALE_3D, 0.85],
                      ]}
                      color={link.quality > 0.6 ? "#15803d" : "#d97706"}
                      lineWidth={1.3}
                      dashed
                      dashSize={0.25}
                      gapSize={0.18}
                    />
                  )
                })}

                {activeIncidents.map((inc) => {
                  const path = inc.route_path || []
                  if (path.length < 2) return null
                  const animating = isIncidentRouteAnimating(inc, nowSec)
                  return path.slice(0, -1).map((nodeId, idx) => {
                    const p1 = findNodePosition(nodeId)
                    const p2 = findNodePosition(path[idx + 1])
                    if (!animating) {
                      return (
                        <Line
                          key={`3d-route-static-${inc.incident_id}-${idx}`}
                          points={[
                            [p1.x / SCALE_3D, p1.y / SCALE_3D, 1.05],
                            [p2.x / SCALE_3D, p2.y / SCALE_3D, 1.05],
                          ]}
                          color="#15803d"
                          lineWidth={2.5}
                        />
                      )
                    }
                    return (
                      <AnimatedPacket3D
                        key={`3d-route-${inc.incident_id}-${idx}`}
                        fromPos={[p1.x / SCALE_3D, p1.y / SCALE_3D, 1.1]}
                        toPos={[p2.x / SCALE_3D, p2.y / SCALE_3D, 1.1]}
                        color={inc.status === "QUEUED" ? "#2563eb" : "#dc2626"}
                      />
                    )
                  })
                })}

                {activeHops.map((pkt) => {
                  const fromP = findNodePosition(pkt.active_hop_from)
                  const toP = findNodePosition(pkt.active_hop_to)
                  return (
                    <AnimatedPacket3D
                      key={`hop-${pkt.id}`}
                      fromPos={[fromP.x / SCALE_3D, fromP.y / SCALE_3D, 1.25]}
                      toPos={[toP.x / SCALE_3D, toP.y / SCALE_3D, 1.25]}
                      color="#ea580c"
                    />
                  )
                })}

                <OrbitControls enableDamping dampingFactor={0.08} />
              </Canvas>
            </div>
          </div>
        </div>

        {/* Bottom Telemetry */}
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          <div className="controls-panel">
            <div className="panel-section">
              <h3 className="flex items-center justify-between">
                <span>Live Multi-Hop SOS Telemetry (AES-256-GCM)</span>
                <RefreshCw size={13} className="text-blue-700" />
              </h3>
              {Object.values(incidents).length === 0 ? (
                <div className="text-xs text-slate-500 py-4 text-center">
                  Drag survivors on the map or trigger SOS on SURVIVOR-06 (5.1 km away) to trace peer mesh routing.
                </div>
              ) : (
                <div className="space-y-2 max-h-[200px] overflow-y-auto">
                  {Object.values(incidents)
                    .slice()
                    .reverse()
                    .map((inc) => (
                      <div
                        key={inc.incident_id}
                        className="p-2.5 rounded bg-slate-50 border border-slate-200 text-xs space-y-1"
                      >
                        <div className="flex justify-between font-mono">
                          <span className="text-slate-900 font-semibold">
                            {inc.incident_id} ({inc.device_id})
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-blue-100 text-blue-800 font-bold">
                            {inc.delivery_state || inc.status}
                          </span>
                        </div>
                        <div className="text-slate-700">
                          {inc.active_hop_from && inc.active_hop_to
                            ? `Transmitting: ${inc.active_hop_from} → ${inc.active_hop_to}`
                            : inc.route_taken || "Queued / searching mesh route..."}{" "}
                          (Hops: {inc.hops ?? 0})
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono truncate">
                          Tag: {inc.auth_tag} | ACK: {inc.acknowledgement_received ? "CONFIRMED" : "PENDING"}
                        </div>
                      </div>
                    ))}
                </div>
              )}
            </div>
          </div>

          <div className="controls-panel">
            <div className="panel-section">
              <h3>Security, Outage &amp; Mesh Event Log</h3>
              {securityEvents.length === 0 ? (
                <div className="text-xs text-slate-500 py-4 text-center">
                  No tamper, replay, outage, or peer-buffering events logged yet.
                </div>
              ) : (
                <div className="space-y-2 max-h-[200px] overflow-y-auto">
                  {securityEvents
                    .slice()
                    .reverse()
                    .map((ev) => (
                      <div
                        key={ev.id}
                        className="p-2 rounded bg-amber-50 border border-amber-300 text-xs"
                      >
                        <div className="flex justify-between font-mono text-amber-900 font-semibold">
                          <span>{ev.event_type}</span>
                          <span>{ev.device_id}</span>
                        </div>
                        <div className="text-slate-700 text-[11px] mt-0.5">{ev.details}</div>
                      </div>
                    ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </main>
    </div>
  )
}

export default NetworkSimulator
