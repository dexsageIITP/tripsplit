import type { MapPosition, RouteStop } from './map-types'

export type RoadProfile = 'car' | 'bike' | 'foot'

export interface RouteSegment {
  id: string
  profile: RoadProfile | null
  positions: MapPosition[]
}

const roadRouteCache = new Map<string, Promise<MapPosition[] | null>>()
let roadRequestQueue = Promise.resolve()
let nextRoadRequestAt = 0

function profileForMode(mode: string): RoadProfile | null {
  if (mode === 'bike') return 'bike'
  if (mode === 'walking') return 'foot'
  if (mode === 'car_cab' || mode === 'bus') return 'car'
  return null
}

export function buildRouteSegments(stops: RouteStop[]): RouteSegment[] {
  const segments: RouteSegment[] = []

  for (let index = 1; index < stops.length; index += 1) {
    const from = stops[index - 1]
    const to = stops[index]
    if (!from.coordinates || !to.coordinates) continue

    const profile = profileForMode(to.mode)
    const previous = segments.at(-1)
    if (profile && previous?.profile === profile && previous.id.endsWith(`:${from.id}`)) {
      previous.id = `${previous.id.slice(0, previous.id.lastIndexOf(':'))}:${to.id}`
      previous.positions.push(to.coordinates)
      continue
    }

    segments.push({
      id: `${from.id}:${to.id}`,
      profile,
      positions: [from.coordinates, to.coordinates],
    })
  }

  return segments
}

export function fetchRoadRoute(positions: MapPosition[], profile: RoadProfile): Promise<MapPosition[] | null> {
  const coordinates = positions.map(([latitude, longitude]) => `${longitude},${latitude}`).join(';')
  const url = `https://routing.openstreetmap.de/routed-${profile}/route/v1/driving/${coordinates}?overview=full&geometries=geojson&steps=false`
  const cached = roadRouteCache.get(url)
  if (cached) return cached

  const request = roadRequestQueue.then(async () => {
    const delay = nextRoadRequestAt - Date.now()
    if (delay > 0) await new Promise((resolve) => window.setTimeout(resolve, delay))
    nextRoadRequestAt = Date.now() + 1100

    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(12_000) })
      if (!response.ok) return null
      const result: unknown = await response.json()
      if (!result || typeof result !== 'object' || !('routes' in result) || !Array.isArray(result.routes)) return null
      const firstRoute = result.routes[0]
      if (!firstRoute || typeof firstRoute !== 'object' || !('geometry' in firstRoute)) return null
      const geometry = firstRoute.geometry
      if (!geometry || typeof geometry !== 'object' || !('coordinates' in geometry) || !Array.isArray(geometry.coordinates)) return null
      const route = geometry.coordinates.flatMap((point: unknown): MapPosition[] => (
        Array.isArray(point) && Number.isFinite(point[0]) && Number.isFinite(point[1])
          ? [[point[1], point[0]]]
          : []
      ))
      return route.length > 1 ? route : null
    } catch {
      return null
    }
  })
  roadRequestQueue = request.then(() => undefined, () => undefined)
  roadRouteCache.set(url, request)
  void request.then((route) => {
    if (!route && roadRouteCache.get(url) === request) roadRouteCache.delete(url)
  })
  return request
}
