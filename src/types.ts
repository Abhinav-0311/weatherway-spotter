export type Position = [number, number]
export type Checkpoint = {
  position: Position
  eta: string
  mile: number
  risk: number | null
  reason: string
  weather: [number | null, number | null, number | null] | null
}

export type Route = {
  id: string
  name: string
  line: Position[]
  miles: number
  seconds: number
  eta: string
  riskMiles: number[]
  unknownMiles: number
  averageRisk: number | null
  checkpoints: Checkpoint[]
}

export type TripPlan = {
  demo: boolean
  origin: string
  destination: string
  departure: string
  load: number
  spacing: number
  recommendation: { id: string | null; reason: string }
  routes: Route[]
  forecast: { position: Position; risks: (number | null)[] }[]
}

export const riskNames = ['Low', 'Moderate', 'High', 'Severe', 'No Travel']

export function timeLabel(date: string | Date, zone?: string) {
  return new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZone: zone, timeZoneName: 'short' }).format(new Date(date))
}

export function duration(seconds: number) {
  const minutes = Math.round(seconds / 60)
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`
}

export function localInput(date: Date) {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
}
