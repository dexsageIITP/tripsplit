export type MapPosition = [number, number]

export interface RouteStop {
  id: string
  kind: 'origin' | 'intermediate' | 'destination'
  city: string
  detail: string
  date: string
  arrivalAt: string | null
  departureAt: string | null
  mode: string
  duration: string
  icon: string
  coordinates: MapPosition | null
}
