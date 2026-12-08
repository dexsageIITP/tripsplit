import { useEffect, useMemo, useState } from 'react'
import { divIcon } from 'leaflet'
import { MapContainer, Marker, Polyline, Popup, TileLayer, useMap, useMapEvents } from 'react-leaflet'
import type { MapPosition, RouteStop } from './lib/map-types'
import { buildRouteSegments, fetchRoadRoute } from './lib/road-routing'
import 'leaflet/dist/leaflet.css'

export function RouteMap({
  stops,
  positions,
  defaultCenter,
}: {
  stops: RouteStop[]
  positions: MapPosition[]
  defaultCenter: MapPosition
}) {
  const mappedStops = stops.flatMap((stop, index) => (
    stop.coordinates ? [{ stop, sequence: index + 1 }] : []
  ))
  const segments = useMemo(() => buildRouteSegments(stops), [stops])
  const routeKey = JSON.stringify(segments.map(({ id, profile, positions: routePositions }) => [id, profile, routePositions]))
  const [routeResult, setRouteResult] = useState<{ key: string; positions: Record<string, MapPosition[]> }>({ key: '', positions: {} })
  const routedPositions = routeResult.key === routeKey ? routeResult.positions : {}

  useEffect(() => {
    let active = true
    segments.forEach((segment) => {
      if (!segment.profile) return
      void fetchRoadRoute(segment.positions, segment.profile).then((route) => {
        if (active && route) {
          setRouteResult((current) => ({
            key: routeKey,
            positions: {
              ...(current.key === routeKey ? current.positions : {}),
              [segment.id]: route,
            },
          }))
        }
      })
    })
    return () => { active = false }
  }, [routeKey, segments])

  return (
    <MapContainer
      aria-label={`Map showing the ${stops.length} stops on this trip`}
      center={positions[0] ?? defaultCenter}
      className="route-map"
      zoom={5}
      scrollWheelZoom={false}
    >
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      <FitRouteMapToStops positions={positions} />
      {segments.map((segment) => (
        <Polyline
          key={segment.id}
          positions={routedPositions[segment.id] ?? segment.positions}
          pathOptions={segment.profile && routedPositions[segment.id]
            ? { color: '#4b3fd6', weight: 4, opacity: 0.86 }
            : { color: '#81839a', weight: 2, opacity: 0.72, dashArray: '5 7' }}
        />
      ))}
      {mappedStops.map(({ stop, sequence }) => (
        <Marker
          icon={divIcon({
            className: 'trip-map-marker',
            html: `<span>${sequence}</span>`,
            iconAnchor: [15, 30],
            iconSize: [30, 30],
            popupAnchor: [0, -28],
          })}
          key={stop.id}
          position={stop.coordinates!}
        >
          <Popup><strong>{sequence}. {stop.city}</strong><br />{stop.date} · {stop.detail}</Popup>
        </Marker>
      ))}
    </MapContainer>
  )
}

export function StopLocationMap({
  center,
  zoom,
  position,
  onSelect,
}: {
  center: MapPosition
  zoom: number
  position: MapPosition | null
  onSelect: (position: MapPosition) => void
}) {
  return (
    <MapContainer
      aria-label="Choose the stop location by clicking on the map"
      center={position ?? center}
      className="stop-location-map"
      scrollWheelZoom={false}
      zoom={zoom}
    >
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      <StopLocationMarker onSelect={onSelect} position={position} />
    </MapContainer>
  )
}

function FitRouteMapToStops({ positions }: { positions: MapPosition[] }) {
  const map = useMap()
  useEffect(() => {
    if (positions.length === 1) {
      map.setView(positions[0], Math.max(map.getZoom(), 8))
    } else if (positions.length > 1) {
      map.fitBounds(positions, { padding: [28, 28] })
    }
  }, [map, positions])
  return null
}

function StopLocationMarker({
  position,
  onSelect,
}: {
  position: MapPosition | null
  onSelect: (position: MapPosition) => void
}) {
  const map = useMapEvents({
    click(event) {
      onSelect([event.latlng.lat, event.latlng.lng])
    },
  })
  const latitude = position?.[0]
  const longitude = position?.[1]

  useEffect(() => {
    if (latitude !== undefined && longitude !== undefined) {
      map.setView([latitude, longitude], Math.max(map.getZoom(), 8))
    }
  }, [latitude, longitude, map])

  return position ? (
    <Marker
      icon={divIcon({
        className: 'trip-map-marker',
        html: '<span>✓</span>',
        iconAnchor: [15, 30],
        iconSize: [30, 30],
      })}
      position={position}
    />
  ) : null
}
