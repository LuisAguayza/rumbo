// Las palabras y los números de la flota vista desde el taller: estados, servicios,
// incidentes. Funciones puras, para que las pantallas no repitan las reglas.
import type {
  FleetState,
  FleetVehicle,
  IncidentKind,
  IncidentSeverity,
  IncidentSource,
  IncidentStatus,
  MaintenanceStatus,
  ServiceView,
  VehicleType,
} from '../api/types'
import type { Tone } from '../components/Badge'
import type { IconName } from '../rumbo/icons'
import { formatKm } from './format'

/** El estado del vehículo como lo dibuja Rumbo: su concepto (ícono y color) y su palabra. */
export const STATE: Record<FleetState, { name: RumboState; label: string; plural: string; tone: Tone }> = {
  stopped: { name: 'detenido', label: 'Detenido', plural: 'Detenidos', tone: 'danger' },
  in_shop: { name: 'en-taller', label: 'En taller', plural: 'En taller', tone: 'warning' },
  on_route: { name: 'en-ruta', label: 'En ruta', plural: 'En ruta', tone: 'info' },
  operational: { name: 'operativo', label: 'Operativo', plural: 'Operativos', tone: 'success' },
  retired: { name: 'baja', label: 'Dado de baja', plural: 'Dados de baja', tone: 'neutral' },
}
export type RumboState = 'detenido' | 'en-taller' | 'en-ruta' | 'operativo' | 'baja'

export const SERVICE: Record<MaintenanceStatus, { name: RumboService; label: string; tone: Tone }> = {
  overdue: { name: 'vencido', label: 'Vencido', tone: 'danger' },
  due_soon: { name: 'por-vencer', label: 'Por vencer', tone: 'warning' },
  ok: { name: 'al-dia', label: 'Al día', tone: 'success' },
}
export type RumboService = 'vencido' | 'por-vencer' | 'al-dia'

export const TYPE_ICON: Record<VehicleType, IconName> = {
  pickup: 'camioneta',
  van: 'furgoneta',
  light_truck: 'camion-liviano',
  heavy_truck: 'camion-pesado',
}

const DAYS_PER_MONTH = 30.4

function days(n: number): string {
  return n === 1 ? '1 día' : `${n} días`
}

/** Cuánto del intervalo se gastó, por km o por fecha: lo que esté más avanzado. 1 = vence hoy. */
export function wearRatio(service: ServiceView): number {
  const byKm = service.interval_km ? service.km_used / service.interval_km : 0
  const byDays = service.interval_months ? service.days_used / (service.interval_months * DAYS_PER_MONTH) : 0
  return Math.max(byKm, byDays)
}

/**
 * El dato que decidió el estado de un servicio, sin rodeos: «1.770 km tarde»,
 * «19 días tarde», «faltan 600 km», «en 5 días», «hoy». Con los dos vencidos (o los dos
 * cerca), manda el más avanzado respecto de su intervalo.
 */
export function serviceDetail(service: ServiceView): string {
  const { km_left: kmLeft, days_left: daysLeft } = service
  const kmShare = kmLeft !== null && service.interval_km ? kmLeft / service.interval_km : null
  const dayShare = daysLeft !== null && service.interval_months ? daysLeft / (service.interval_months * DAYS_PER_MONTH) : null
  const byKm = kmShare !== null && (dayShare === null || kmShare <= dayShare)
  if (byKm && kmLeft !== null) {
    if (kmLeft < 0) return `${formatKm(-kmLeft)} tarde`
    if (kmLeft === 0) return 'en el límite'
    return `faltan ${formatKm(kmLeft)}`
  }
  if (daysLeft === null) return '—'
  if (daysLeft < 0) return `${days(-daysLeft)} tarde`
  if (daysLeft === 0) return 'hoy'
  return `en ${days(daysLeft)}`
}

/** La nota de la tarjeta de un vehículo: lo que hay que saber de él de un vistazo. */
export function tileNote(vehicle: FleetVehicle): string | undefined {
  switch (vehicle.state) {
    case 'stopped':
      return vehicle.incident && vehicle.incident.severity !== 'can_continue' && vehicle.incident.incident_kind
        ? INCIDENT_KIND[vehicle.incident.incident_kind]
        : 'Fuera de servicio'
    case 'in_shop':
      return vehicle.work_order?.code ?? 'En taller'
    case 'on_route':
      return vehicle.trip ? `→ ${vehicle.trip.destination}` : undefined
    case 'retired':
      return undefined
    case 'operational': {
      const worst = vehicle.worst_service
      if (!worst || worst.status === 'ok') return undefined
      return `${worst.kind_label} · ${serviceDetail(worst)}`
    }
  }
}

// ---------------------------------------------------------------------------
// Incidentes

export const INCIDENT_KIND: Record<IncidentKind, string> = {
  mechanical: 'Frenos o motor',
  tire: 'Llanta',
  overheating: 'Sobrecalentamiento',
  electrical: 'Falla eléctrica',
  road_blocked: 'Vía bloqueada',
  roadworks: 'Control u obra',
  weather: 'Clima',
  no_signal: 'Sin señal GPS',
  long_stop: 'Parada larga',
}

export const MECHANICAL_KINDS: IncidentKind[] = ['mechanical', 'tire', 'overheating', 'electrical']
export const ROAD_KINDS: IncidentKind[] = ['road_blocked', 'roadworks', 'weather', 'long_stop']

export function isRoad(kind: IncidentKind | null): boolean {
  return kind !== null && !MECHANICAL_KINDS.includes(kind)
}

export const SEVERITY: Record<IncidentSeverity, string> = {
  can_continue: 'Puede seguir',
  must_stop: 'Debe parar',
  out_of_service: 'Fuera de servicio',
}

export const INCIDENT_STATUS: Record<IncidentStatus, { label: string; icon: IconName }> = {
  pending: { label: 'Pendiente', icon: 'por-vencer' },
  ordered: { label: 'Con orden', icon: 'orden-de-trabajo' },
  closed: { label: 'Cerrado', icon: 'al-dia' },
}

export const SOURCE: Record<IncidentSource, string> = {
  driver: 'Conductor',
  mechanic: 'Mecánico',
  manager: 'Jefe de flota',
  gps: 'GPS',
}

/** «35 min», «1 h 10 min», «2 h». */
export function formatDuration(minutes: number): string {
  if (minutes < 60) return `${minutes} min`
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return rest ? `${hours} h ${rest} min` : `${hours} h`
}
