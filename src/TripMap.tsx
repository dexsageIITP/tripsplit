import { useEffect } from 'react'
import { divIcon } from 'leaflet'
import { MapContainer, Marker, Polyline, Popup, TileLayer, useMap, useMapEvents } from 'react-leaflet'
import type { MapPosition, RouteStop } from './lib/map-types'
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
      {positions.length > 1 && <Polyline positions={positions} pathOptions={{ color: '#4b3fd6', weight: 4, opacity: 0.8 }} />}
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
