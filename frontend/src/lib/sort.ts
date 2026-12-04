import type { Assignment } from '../api/types'

// El orden de las tablas. `sort` es la columna (`placa`) o la columna al revés
// (`-placa`); vacío, el orden de por omisión de la tabla.

export type Comparators<T> = Record<string, (a: T, b: T) => number>

/** Compara textos como en español: sin mayúsculas ni tildes de por medio. */
export function byText(a: string | null | undefined, b: string | null | undefined): number {
  return (a ?? '').localeCompare(b ?? '', 'es', { sensitivity: 'base', numeric: true })
}

/** Una copia ordenada por `sort`; sin `sort` (o sin columna conocida), tal como vino. */
export function sortRows<T>(rows: readonly T[], sort: string, comparators: Comparators<T>): T[] {
  const compare = comparators[sort.replace(/^-/, '')]
  if (!compare) return [...rows]
  const sign = sort.startsWith('-') ? -1 : 1
  return [...rows].sort((a, b) => sign * compare(a, b))
}

/** El orden para la API: la columna de la pantalla traducida a la de la API, y su sentido. */
export function apiSort(sort: string, columns: Record<string, string>): { sort?: string; dir?: 'asc' | 'desc' } {
  const column = columns[sort.replace(/^-/, '')]
  if (!column) return {}
  return { sort: column, dir: sort.startsWith('-') ? 'desc' : 'asc' }
}

/** Las asignaciones de un vehículo o de un conductor. Una vigente termina después que cualquiera. */
export const ASSIGNMENT_SORTS: Comparators<Assignment> = {
  conductor: (a, b) => byText(a.driver_name, b.driver_name),
  placa: (a, b) => byText(a.plate, b.plate),
  desde: (a, b) => a.starts_on.localeCompare(b.starts_on),
  hasta: (a, b) => (a.ends_on ?? '9999').localeCompare(b.ends_on ?? '9999'),
}

/** Si la columna es la del orden y en qué sentido. */
export function sortState(column: string, sort: string, defaultSort = '') {
  const effective = sort || defaultSort
  const active = column === '' ? effective === '' : effective.replace(/^-/, '') === column
  const descending = effective.startsWith('-')
  return {
    active,
    descending,
    ariaSort: active && column ? (descending ? 'descending' : 'ascending') : undefined,
  } as const
}

/** Las columnas de la tabla y las de la API (`sort` de /api/trips). */
export const TRIP_SORTS: Record<string, string> = {
  salida: 'departed_at',
  vehiculo: 'plate',
  conductor: 'driver',
  ruta: 'route',
  cliente: 'client',
  peso: 'weight_kg',
  llegada: 'arrived_at',
  km: 'distance_km',
}
/** Sin orden elegido, la API da la salida más nueva primero. */
export const TRIP_DEFAULT_SORT = '-salida'

/** Las columnas de la tabla y las de la API (`sort` de /api/work-orders). */
export const WORK_ORDER_SORTS: Record<string, string> = {
  orden: 'number',
  placa: 'plate',
  descripcion: 'description',
  prioridad: 'priority',
  mecanico: 'assignee',
  abierta: 'opened_at',
  total: 'total',
  estado: 'status',
}
/** Sin orden elegido, la API da la más nueva primero. */
export const WORK_ORDER_DEFAULT_SORT = '-orden'
