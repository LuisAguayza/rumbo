import { Banner, Button, LayerCard, Meter, cn } from '@cloudflare/kumo'
import { WarningIcon } from '@phosphor-icons/react'
import { useQuery } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { api } from '../api/client'
import type { IncidentDetail, LiveEvent, LiveRoad, LiveTrip } from '../api/types'
import { useAuth, useCanManageFleet } from '../auth/context'
import { Badge } from '../components/Badge'
import { IncidentDecision } from '../components/IncidentDecision'
import { ReportIncidentDialog } from '../components/ReportIncidentDialog'
import { LiveMap } from '../components/LiveMap'
import { PageHeader } from '../components/PageHeader'
import { SimulationControl } from '../components/SimulationControl'
import { EmptyRow, SortableTh, Table, TableBody, TableHead, Td, Tr } from '../components/Table'
import { ErrorMessage, Link, Loading, Muted, SectionTitle } from '../components/ui'
import { formatAgo, formatKm, formatTime, formatWeight } from '../lib/format'
import { isRoad } from '../lib/fleet'
import { byText, sortRows, type Comparators } from '../lib/sort'
import { useVehicleOverview } from '../lib/queries'
import { Icon, IncidentBadge, PlateChip, WearBar } from '../rumbo/components'
import { heading, lens, orientRoad } from '../lib/liveMap'
import { useLive, useNow, type Connection } from '../lib/useLive'

export function LivePage() {
  const live = useLive()
  const now = useNow()
  const isAdmin = useAuth().hasRole('admin')
  const [highlighted, setHighlighted] = useState<number | null>(null)
  const [selectedId, setSelectedId] = useState<number | null>(null)
  // El viaje abierto en el diálogo sigue actualizándose; si llega a destino mientras se mira,
  // se queda la última versión conocida.
  const [lastSelected, setLastSelected] = useState<LiveTrip | null>(null)

  if (live.error) return <ErrorMessage error={live.error} />
  if (!live.data) return <Loading />
  const { roads, cities, trips, events } = live.data

  const selected = trips.find((t) => t.id === selectedId) ?? (selectedId === null ? null : lastSelected)
  const open = (trip: LiveTrip) => {
    setSelectedId(trip.id)
    setLastSelected(trip)
  }
  const withIncident = trips.filter((t) => t.incidents.length > 0).length
  const nextHour = trips.filter((t) => new Date(t.eta).getTime() - now.getTime() <= 3600_000).length
  const load = trips.reduce((sum, t) => sum + t.weight_kg, 0)

  return (
    <div className="space-y-5">
      <PageHeader
        icon="en-vivo"
        title="En vivo"
        actions={
          <div className="flex flex-wrap items-center gap-3">
            {isAdmin && <SimulationControl />}
            <ConnectionStatus connection={live.connection} />
          </div>
        }
      />

      <div className="flex flex-wrap gap-x-10 gap-y-3">
        <Stat label="En ruta" value={String(trips.length)} />
        <Stat label="Con incidente" value={String(withIncident)} warning={withIncident > 0} />
        <Stat label="Llegan en la próxima hora" value={String(nextHour)} />
        <Stat label="Carga en ruta" value={formatWeight(load)} />
      </div>

      {/* En el teléfono, uno debajo del otro: mapa, viajes, bitácora. Desde lg, los viajes van en
          una columna a la derecha, al lado del mapa y de la bitácora. */}
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_380px] lg:gap-y-6">
        <LayerCard className="min-w-0 overflow-hidden lg:col-start-1 lg:row-start-1">
          <LayerCard.Primary className="block p-0">
            <LiveMap
              roads={roads}
              cities={cities}
              trips={trips}
              highlighted={highlighted}
              onSelect={open}
              onHighlight={(trip) => setHighlighted(trip?.id ?? null)}
            />
          </LayerCard.Primary>
        </LayerCard>

        {/* Elegido un camión, su panel ocupa el lugar de la lista; al cerrarlo, vuelve la lista. */}
        {selected ? (
          <TripPanel
            trip={selected}
            roads={roads}
            events={events}
            now={now}
            arrived={!trips.some((t) => t.id === selected.id)}
            onClose={() => setSelectedId(null)}
          />
        ) : (
          <LayerCard className="lg:sticky lg:top-6 lg:col-start-2 lg:row-span-2 lg:row-start-1">
            <LayerCard.Secondary className="justify-between">
              <h2 className="text-kumo-strong">Viajes en curso</h2>
              <Muted>por llegada</Muted>
            </LayerCard.Secondary>
            <LayerCard.Primary className="block p-0 py-1">
              {trips.length === 0 && <p className="px-4 py-3 text-kumo-subtle">No hay camiones en ruta.</p>}
              {trips.map((trip) => (
                <TripRow
                  key={trip.id}
                  trip={trip}
                  cities={cities}
                  highlighted={trip.id === highlighted}
                  onSelect={open}
                  onHighlight={(t) => setHighlighted(t?.id ?? null)}
                />
              ))}
            </LayerCard.Primary>
          </LayerCard>
        )}

        <div className="min-w-0 space-y-3 lg:col-start-1 lg:row-start-2">
          <SectionTitle>Bitácora</SectionTitle>
          <EventTable events={events} />
        </div>
      </div>
    </div>
  )
}

// La bitácora muestra los últimos movimientos; la API manda hasta 40.
const EVENTS_SHOWN = 15

const EVENT_SORTS: Comparators<LiveEvent> = {
  hora: (a, b) => a.occurred_at.localeCompare(b.occurred_at) || a.id - b.id,
  camion: (a, b) => byText(a.plate, b.plate),
  movimiento: (a, b) => byText(withoutPlate(a), withoutPlate(b)),
}

/** Los últimos movimientos, como las demás tablas de la app: hora, camión, qué pasó. */
function EventTable({ events }: { events: LiveEvent[] }) {
  // Por omisión, lo último arriba (así llega). Se ordenan los que se ven.
  const [sort, setSort] = useState('')
  const shown = sortRows(events.slice(0, EVENTS_SHOWN), sort, EVENT_SORTS)
  const header = (column: string, label: string, className: string) => (
    <SortableTh column={column} label={label} sort={sort} defaultSort="-hora" onSort={setSort} className={className} />
  )
  return (
    <Table>
      <TableHead>
        {header('hora', 'Hora', 'w-16')}
        {header('camion', 'Camión', 'w-28')}
        {header('movimiento', 'Movimiento', '')}
      </TableHead>
      <TableBody>
        {events.length === 0 && <EmptyRow colSpan={3}>Todavía no hay movimientos.</EmptyRow>}
        {shown.map((event) => (
          <Tr key={event.id}>
            <Td className="text-kumo-subtle tabular-nums">{formatTime(event.occurred_at)}</Td>
            <Td className="font-medium text-kumo-strong">{event.plate}</Td>
            <Td className="whitespace-normal">
              {event.kind === 'incident' ? (
                <span className="flex flex-wrap items-center gap-2">
                  <Badge tone="warning">Incidente</Badge>
                  {withoutPlate(event)}
                </span>
              ) : (
                withoutPlate(event)
              )}
            </Td>
          </Tr>
        ))}
      </TableBody>
    </Table>
  )
}

/** «ABD-1123 pasó por Molleturo» → «Pasó por Molleturo»: la placa ya está en su columna. */
function withoutPlate(event: LiveEvent): string {
  if (!event.message.startsWith(event.plate)) return event.message
  const rest = event.message.slice(event.plate.length).trim()
  return rest.charAt(0).toUpperCase() + rest.slice(1)
}

function ConnectionStatus({ connection }: { connection: Connection }) {
  if (connection === 'live') return <Badge tone="success">Recibiendo posiciones</Badge>
  if (connection === 'reconnecting') return <Badge tone="warning">Reconectando…</Badge>
  return <Badge>Conectando…</Badge>
}

function Stat({ label, value, warning = false }: { label: string; value: string; warning?: boolean }) {
  return (
    <div>
      <p className="text-sm text-kumo-subtle">{label}</p>
      <p className={cn('text-2xl font-semibold', warning ? 'text-kumo-warning' : 'text-kumo-strong')}>{value}</p>
    </div>
  )
}

/** «Derrumbe en la vía, paso a un carril» → «Derrumbe en la vía»: lo que cabe en una etiqueta. */
function shortIncident(detail: string): string {
  return detail.split(',')[0]
}

/** Flecha que apunta de la ciudad de origen a la de destino, como se ven en el mapa. */
function DirectionArrow({ angle, warning }: { angle: number; warning: boolean }) {
  return (
    <svg viewBox="-10 -10 20 20" className="size-4.5 shrink-0" aria-hidden="true">
      <path
        d="M0 -8 L6.5 6.5 L0 3 L-6.5 6.5 Z"
        transform={`rotate(${angle.toFixed(0)})`}
        className={warning ? 'fill-kumo-warning' : 'fill-kumo-brand'}
      />
    </svg>
  )
}

function TripRow({
  trip,
  cities,
  highlighted,
  onSelect,
  onHighlight,
}: {
  trip: LiveTrip
  cities: { name: string; lat: number; lon: number }[]
  highlighted: boolean
  onSelect: (trip: LiveTrip) => void
  onHighlight: (trip: LiveTrip | null) => void
}) {
  const angle = useMemo(() => {
    const from = cities.find((c) => c.name === trip.origin)
    const to = cities.find((c) => c.name === trip.destination)
    const cuenca = cities.find((c) => c.name === 'Cuenca')
    if (!from || !to || !cuenca) return 0
    const project = lens(cuenca)
    return heading(project(from.lat, from.lon), project(to.lat, to.lon))
  }, [cities, trip.origin, trip.destination])
  const incident = trip.incidents[0]

  return (
    <button
      type="button"
      onClick={() => onSelect(trip)}
      onMouseEnter={() => onHighlight(trip)}
      onMouseLeave={() => onHighlight(null)}
      onFocus={() => onHighlight(trip)}
      onBlur={() => onHighlight(null)}
      className={cn(
        'grid w-full cursor-pointer grid-cols-[18px_minmax(0,1fr)_auto] items-center gap-x-2.5 px-4 py-2 text-left hover:bg-kumo-elevated focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-kumo-brand',
        highlighted && 'bg-kumo-elevated',
      )}
    >
      <span className="row-span-2">
        <DirectionArrow angle={angle} warning={!!incident} />
      </span>
      <span className="flex min-w-0 items-center gap-1.5">
        {/* El destino no se corta; si no cabe todo, se corta la etiqueta del incidente. */}
        <span className="shrink-0 font-medium text-kumo-strong">→ {trip.destination}</span>
        {incident && (
          <span className="min-w-0 truncate" title={incident.detail}>
            <Badge tone="warning">{shortIncident(incident.detail)}</Badge>
          </span>
        )}
      </span>
      <span className="font-semibold text-kumo-strong tabular-nums">{formatTime(trip.eta)}</span>
      <span className="truncate text-sm text-kumo-subtle">
        {trip.plate} · desde {trip.origin}
      </span>
      <span className="text-right text-sm whitespace-nowrap text-kumo-subtle">
        {formatKm(Math.max(0, trip.km_total - trip.km_done))}
      </span>
    </button>
  )
}

/**
 * El camión elegido: su incidente pendiente y qué se hace con él, su mantenimiento y el
 * viaje. Reemplaza a la lista de viajes mientras está abierto.
 */
function TripPanel({
  trip,
  roads,
  events,
  now,
  arrived,
  onClose,
}: {
  trip: LiveTrip
  roads: LiveRoad[]
  events: LiveEvent[]
  now: Date
  arrived: boolean
  onClose: () => void
}) {
  const canManage = useCanManageFleet()
  const [reporting, setReporting] = useState(false)
  const overview = useVehicleOverview(trip.vehicle_id)
  const vehicle = overview.data?.vehicle
  const pending = vehicle?.incident && !isRoad(vehicle.incident.incident_kind) ? vehicle.incident : null
  const incident = useQuery({
    queryKey: ['incidents', pending?.id],
    queryFn: () => api<IncidentDetail>(`/incidents/${pending?.id}`),
    enabled: pending !== null,
  })
  const worst = (overview.data?.services ?? []).slice(0, 3)

  return (
    <LayerCard
      aria-label={`${trip.plate} · ${trip.origin} → ${trip.destination}`}
      className="space-y-5 p-5 lg:sticky lg:top-6 lg:col-start-2 lg:row-span-2 lg:row-start-1"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2>
            <PlateChip plate={trip.plate} type={trip.vehicle_type} href={`/vehiculos/${trip.vehicle_id}`} />
          </h2>
          <p className="mt-1 text-sm text-kumo-subtle">
            {vehicle ? `${vehicle.make} ${vehicle.model} ${vehicle.year} · ${formatKm(vehicle.odometer_km)} · ` : ''}
            {trip.driver_name}
          </p>
        </div>
        <Button variant="ghost" size="sm" shape="square" aria-label="Cerrar panel" onClick={onClose}>
          <Icon name="cerrar" size={18} />
        </Button>
      </div>

      {pending && (
        <div className="space-y-2 rounded-lg bg-kumo-recessed p-4">
          <IncidentBadge kind={pending.incident_kind} severity={pending.severity} />
          <p className="text-kumo-strong">{pending.detail}</p>
          <p className="text-sm text-kumo-subtle">
            {pending.place} · {formatTime(pending.occurred_at)}
            {incident.data?.reported_by && ` · ${incident.data.reported_by}`}
          </p>
        </div>
      )}

      {!pending && vehicle?.work_order && (
        <div className="flex items-center gap-3 rounded-lg bg-kumo-recessed p-4 text-sm">
          <Icon name="orden-de-trabajo" size={18} className="text-kumo-subtle" />
          <span className="min-w-0 flex-1">
            <Link href={`/ordenes/${vehicle.work_order.id}`}>
              {vehicle.work_order.code} · {vehicle.work_order.description}
            </Link>
            <span className="block text-kumo-subtle">{vehicle.work_order.assignee_name ?? 'Sin mecánico'}</span>
          </span>
        </div>
      )}

      {worst.length > 0 && (
        <section className="space-y-3">
          <h3 className="font-semibold text-kumo-strong">Mantenimiento</h3>
          {worst.map((service) => (
            <WearBar
              key={service.plan_id}
              service={service}
              compact
              icon={service.kind === 'tires' ? 'llanta' : 'desgaste'}
            />
          ))}
        </section>
      )}

      {pending && incident.data && incident.data.status === 'pending' && canManage && (
        <IncidentDecision key={incident.data.id} incident={incident.data} />
      )}

      <div className="rounded-lg bg-kumo-recessed p-4">
        <TripDetail trip={trip} roads={roads} events={events} now={now} arrived={arrived} />
      </div>

      {!arrived && (
        <Button icon={<Icon name="incidente" />} onClick={() => setReporting(true)}>
          Reportar incidente
        </Button>
      )}
      <ReportIncidentDialog
        open={reporting}
        onOpenChange={setReporting}
        vehicleId={trip.vehicle_id}
        place={trip.near}
      />
    </LayerCard>
  )
}

function TripDetail({
  trip,
  roads,
  events,
  now,
  arrived,
}: {
  trip: LiveTrip
  roads: LiveRoad[]
  events: LiveEvent[]
  now: Date
  arrived: boolean
}) {
  const left = Math.max(0, trip.km_total - trip.km_done)
  const delay = trip.incidents.reduce((sum, i) => sum + (i.delay_minutes ?? 0), 0)

  return (
    <div className="flex flex-col gap-5">
      {arrived ? (
        <Banner variant="default" title={`Llegó a ${trip.destination}.`} />
      ) : (
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <span className="text-3xl font-semibold text-kumo-strong">Llega {formatTime(trip.eta)}</span>
          <Muted>
            {formatKm(left)} por recorrer{delay > 0 && ` · incluye +${delay} min`}
          </Muted>
        </div>
      )}

      <div className="space-y-1.5">
        <Meter
          label={`${formatKm(trip.km_done)} de ${formatKm(trip.km_total)}`}
          value={trip.km_done}
          max={trip.km_total}
          indicatorClassName={trip.incidents.length > 0 ? 'bg-kumo-warning' : 'bg-kumo-brand'}
        />
        <p className="text-sm text-kumo-subtle">
          {trip.speed_kmh === null ? 'Sin velocidad todavía' : `${trip.speed_kmh} km/h`} · señal{' '}
          {trip.last_seen_at ? formatAgo(trip.last_seen_at, now) : 'pendiente'} · cerca de {trip.near}
        </p>
      </div>

      {/* Los mecánicos van arriba, en el panel, con su decisión; aquí, las demoras de la vía. */}
      {trip.incidents
        .filter((incident) => isRoad(incident.incident_kind))
        .map((incident) => (
          <Banner
            key={incident.id}
            variant="alert"
            icon={<WarningIcon weight="fill" />}
            title={`${shortIncident(incident.detail)} cerca de ${incident.place} · ${formatTime(incident.occurred_at)}`}
            description={
              incident.detail.includes(',')
                ? `${incident.detail.split(',').slice(1).join(',').trim()}${incident.delay_minutes ? `, unos ${incident.delay_minutes} min de demora` : ''}.`
                : incident.delay_minutes
                  ? `Unos ${incident.delay_minutes} min de demora.`
                  : undefined
            }
          />
        ))}

      <dl className="grid grid-cols-[100px_minmax(0,1fr)] gap-x-3 gap-y-1.5">
        <dt className="text-kumo-subtle">Carga</dt>
        <dd className="text-kumo-strong">
          {trip.cargo} · {formatWeight(trip.weight_kg)}
        </dd>
        <dt className="text-kumo-subtle">Salió</dt>
        <dd className="text-kumo-strong">
          {formatTime(trip.departed_at)} de {trip.origin}
        </dd>
      </dl>

      <Stops trip={trip} roads={roads} events={events} now={now} />
    </div>
  )
}

/**
 * El recorrido como una línea de paradas: lo ya pasado con su hora (de la bitácora, si la
 * tiene), «ahora» donde está el camión y lo que falta con la hora estimada, repartiendo lo que
 * queda hasta la llegada según los km.
 */
function Stops({ trip, roads, events, now }: { trip: LiveTrip; roads: LiveRoad[]; events: LiveEvent[]; now: Date }) {
  const points = orientRoad(roads, trip.origin, trip.destination)
  if (!points) return null
  const passedAt = new Map(
    events.filter((e) => e.trip_id === trip.id && e.kind === 'passed').map((e) => [e.place, e.occurred_at]),
  )
  const remainingMs = Math.max(0, new Date(trip.eta).getTime() - now.getTime())
  const leftKm = Math.max(0.1, trip.km_total - trip.km_done)
  const estimate = (km: number) => new Date(now.getTime() + (remainingMs * (km - trip.km_done)) / leftKm)
  const nextIndex = points.findIndex((p) => p.km > trip.km_done)
  const stopped = trip.incidents.length > 0

  type Stop = { key: string; name: string; time: string; state: 'done' | 'now' | 'next' }
  const stops: Stop[] = []
  points.forEach((p, i) => {
    if (i === nextIndex) {
      stops.push({
        key: 'now',
        name: stopped ? `Detenido cerca de ${trip.near}` : `Hacia ${p.name}`,
        time: 'ahora',
        state: 'now',
      })
    }
    const done = nextIndex === -1 || i < nextIndex
    const time = done
      ? i === 0
        ? formatTime(trip.departed_at)
        : passedAt.has(p.name)
          ? formatTime(passedAt.get(p.name))
          : ''
      : `~${formatTime(i === points.length - 1 ? trip.eta : estimate(p.km))}`
    stops.push({ key: p.name, name: p.name, time, state: done ? 'done' : 'next' })
  })

  return (
    <ol className="relative">
      {stops.map((stop, i) => (
        <li key={stop.key} className="relative grid grid-cols-[18px_minmax(0,1fr)_auto] items-center gap-2.5 py-1">
          {i > 0 && (
            <span
              aria-hidden="true"
              className={cn(
                'absolute top-[-50%] left-[8px] h-full w-0.5',
                stop.state === 'next' ? 'bg-kumo-fill' : 'bg-kumo-brand',
              )}
            />
          )}
          <span
            aria-hidden="true"
            className={cn(
              'relative z-10 justify-self-center rounded-full border-2',
              stop.state === 'done' && 'size-2.5 border-kumo-brand bg-kumo-brand',
              stop.state === 'now' && 'size-3.5 border-kumo-base',
              stop.state === 'now' && (stopped ? 'bg-kumo-warning' : 'bg-kumo-brand'),
              stop.state === 'next' && 'size-2.5 border-kumo-interact bg-kumo-base',
            )}
          />
          <span
            className={cn(
              stop.state === 'now' ? 'font-semibold text-kumo-strong' : 'text-kumo-default',
              stop.state === 'next' && 'text-kumo-subtle',
            )}
          >
            {stop.name}
          </span>
          <span className="text-sm text-kumo-subtle tabular-nums">{stop.time}</span>
        </li>
      ))}
    </ol>
  )
}
