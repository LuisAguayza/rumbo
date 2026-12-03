export type Role = 'admin' | 'fleet_manager' | 'mechanic'

export type User = {
  id: number
  name: string
  email: string
  role: Role
  active: boolean
}

export type VehicleType = 'heavy_truck' | 'light_truck' | 'van' | 'pickup'
export type VehicleStatus = 'active' | 'in_shop' | 'out_of_service' | 'retired'
export type Base = 'Cuenca' | 'Guayaquil'

export type Vehicle = {
  id: number
  plate: string
  make: string
  model: string
  year: number
  type: VehicleType
  base: Base
  odometer_km: number
  status: VehicleStatus
  created_at: string
}

export type MaintenanceKind = 'oil' | 'brakes' | 'clutch' | 'tires' | 'alignment' | 'general'

export type MaintenancePlan = {
  id: number
  vehicle_id: number
  kind: MaintenanceKind
  kind_label: string
  interval_km: number | null
  interval_months: number | null
  last_done_on: string
  last_done_km: number
  next_due_on?: string | null
  next_due_km?: number | null
  days_left?: number | null
  km_left?: number | null
  status?: MaintenanceStatus
}

export type MaintenanceStatus = 'ok' | 'due_soon' | 'overdue'

export type FleetPlan = MaintenancePlan & {
  plate: string
  make: string
  model: string
  odometer_km: number
}

export type MaintenanceRecord = {
  id: number
  plan_id: number | null
  vehicle_id: number
  kind: MaintenanceKind
  kind_label: string
  performed_on: string
  odometer_km: number
  shop: string
  cost_usd: string
  notes: string
}

export type Page<T> = {
  items: T[]
  total: number
  page: number
  page_size: number
}

export type OdometerSource = 'initial' | 'manual' | 'maintenance' | 'trip'

export type OdometerReading = {
  id: number
  reading_km: number
  recorded_at: string
  source: OdometerSource
}

export type LicenseType = 'C' | 'E'

export type Driver = {
  id: number
  first_name: string
  last_name: string
  full_name: string
  cedula: string
  phone: string
  license_type: LicenseType
  license_expires_on: string
  base: Base
  active: boolean
  created_at: string
}

export type Assignment = {
  id: number
  driver_id: number
  driver_name: string
  vehicle_id: number
  plate: string
  starts_on: string
  ends_on: string | null
}

export type Dashboard = {
  maintenance: {
    overdue: number
    due_soon: number
    items: FleetPlan[]
    due_soon_days: number
    due_soon_km: number
  }
  vehicles_by_status?: Partial<Record<VehicleStatus, number>>
  vehicles_without_driver?: Pick<Vehicle, 'id' | 'plate' | 'make' | 'model' | 'base'>[]
}

export type Priority = 'low' | 'medium' | 'high'
export type WorkOrderStatus = 'open' | 'in_progress' | 'completed' | 'cancelled'

export type WorkOrder = {
  id: number
  number: number
  code: string
  vehicle_id: number
  plate: string
  plan_id: number | null
  description: string
  priority: Priority
  status: WorkOrderStatus
  assignee_id: number | null
  assignee_name: string | null
  labor_usd: string
  parts_usd: string
  total_usd: string
  opened_at: string
  started_at: string | null
  completed_at: string | null
  cancelled_at: string | null
}

export type Mechanic = { id: number; name: string }

export type Attachment = {
  id: number
  work_order_id: number | null
  filename: string
  content_type: string
  size_bytes: number
  uploaded_by: number
  uploaded_by_name: string
  created_at: string
}

export type Trip = {
  id: number
  vehicle_id: number
  plate: string
  driver_id: number
  driver_name: string
  origin: string
  destination: string
  departed_at: string
  arrived_at: string | null
  start_km: number
  end_km: number | null
  distance_km: number | null
  client: string
  cargo: string
  weight_kg: number
}

// «En vivo»: lo que manda GET /api/live y, después, el stream de /api/live/stream.

export type RoadPoint = { name: string; lat: number; lon: number; km: number }

export type LiveRoad = { origin: string; destination: string; km: number; points: RoadPoint[] }

export type LiveCity = { name: string; lat: number; lon: number }

export type LiveIncident = {
  id: number
  place: string
  detail: string
  delay_minutes: number | null
  occurred_at: string
}

export type LiveTrip = {
  id: number
  vehicle_id: number
  plate: string
  vehicle_type: VehicleType
  driver_name: string
  origin: string
  destination: string
  departed_at: string
  client: string
  cargo: string
  weight_kg: number
  km_done: number
  km_total: number
  lat: number | null
  lon: number | null
  speed_kmh: number | null
  last_seen_at: string | null
  near: string
  eta: string
  incidents: LiveIncident[]
}

export type LiveEventKind = 'departed' | 'passed' | 'incident' | 'incident_cleared' | 'arrived'

export type LiveEvent = {
  id: number
  trip_id: number
  plate: string
  kind: LiveEventKind
  occurred_at: string
  place: string
  detail: string
  delay_minutes: number | null
  message: string
}

export type LiveSnapshot = {
  server_time: string
  roads: LiveRoad[]
  cities: LiveCity[]
  trips: LiveTrip[]
  events: LiveEvent[]
}

/** Aceleración del simulador, que un administrador sube desde «En vivo». Sin ella, todo en null. */
export type Simulation = { speed: number | null; until: string | null; set_by: string | null }
