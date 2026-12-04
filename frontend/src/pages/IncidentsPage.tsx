import { LayerCard, cn } from '@cloudflare/kumo'
import { useQuery } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { api } from '../api/client'
import { PageTitle } from '../components/PageHeader'
import type { Incident, IncidentDetail, IncidentList } from '../api/types'
import { useCanManageFleet } from '../auth/context'
import { IncidentDecision } from '../components/IncidentDecision'
import { ReportIncidentDialog } from '../components/ReportIncidentDialog'
import { Segmented } from '../components/Segmented'
import { Button, ErrorMessage, LinkButton, Loading, Muted } from '../components/ui'
import { formatDuration, INCIDENT_KIND, INCIDENT_STATUS, isRoad, SOURCE } from '../lib/fleet'
import { byText, sortRows, sortState, type Comparators } from '../lib/sort'
import { SortButton } from '../components/Table'
import { formatAgo, formatDate, formatTime } from '../lib/format'
import { useNow } from '../lib/useLive'
import { useUrlState } from '../lib/useUrlState'
import { Icon, IncidentBadge, PlateChip, WearBar } from '../rumbo/components'

const ORDER_STATUS: Record<string, string> = {
  open: 'Abierta',
  in_progress: 'En curso',
  completed: 'Completada',
  cancelled: 'Cancelada',
}

/** «Hoy 06:52», «29 nov 2026 10:05». */
const STATUS_RANK = { pending: 0, ordered: 1, closed: 2 } as const

const INCIDENT_SORTS: Comparators<Incident> = {
  incidente: (a, b) =>
    byText(
      a.incident_kind ? INCIDENT_KIND[a.incident_kind] : '',
      b.incident_kind ? INCIDENT_KIND[b.incident_kind] : '',
    ),
  vehiculo: (a, b) => byText(a.vehicle.plate, b.vehicle.plate),
  cuando: (a, b) => a.occurred_at.localeCompare(b.occurred_at) || a.id - b.id,
  // Lo pendiente primero.
  estado: (a, b) => STATUS_RANK[a.status ?? 'closed'] - STATUS_RANK[b.status ?? 'closed'],
}

function when(iso: string, now: Date): string {
  const sameDay = formatDate(iso) === formatDate(now.toISOString())
  return `${sameDay ? 'Hoy' : formatDate(iso)}, ${formatTime(iso)}`
}

function whereOf(incident: Incident): string {
  return incident.trip ? `${incident.place} · ${incident.trip.origin} → ${incident.trip.destination}` : incident.place
}

export function IncidentsPage() {
  const canManage = useCanManageFleet()
  const [params, setParam] = useUrlState(['estado', 'tipo', 'id', 'orden'] as const)
  const [reporting, setReporting] = useState(false)
  const now = useNow(60_000)
  const list = useQuery({
    queryKey: ['incidents', 'list', params.estado, params.tipo],
    queryFn: () => api<IncidentList>('/incidents', { params: { status: params.estado, category: params.tipo } }),
  })
  // Sin uno elegido, el primero de la lista.
  const selectedId = params.id ? Number(params.id) : (list.data?.items[0]?.id ?? null)

  const counts = list.data?.counts
  return (
    <div>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <PageTitle icon="incidente">Incidentes</PageTitle>
        <Button variant="primary" icon={<Icon name="crear" />} onClick={() => setReporting(true)}>
          Reportar incidente
        </Button>
      </div>

      <div className="mb-5 flex flex-wrap gap-3">
        <Segmented
          label="Estado"
          value={params.estado}
          onChange={(value) => setParam('estado', value)}
          segments={[
            { value: '', label: <Count label="Todos" n={counts?.all} /> },
            { value: 'pending', label: <Count label="Pendientes" n={counts?.pending} /> },
            { value: 'ordered', label: <Count label="Con orden" n={counts?.ordered} /> },
            { value: 'closed', label: <Count label="Cerrados" n={counts?.closed} /> },
          ]}
        />
        <Segmented
          label="Tipo"
          value={params.tipo}
          onChange={(value) => setParam('tipo', value)}
          segments={[
            { value: '', label: 'Todos' },
            { value: 'mechanical', label: 'Mecánicos' },
            { value: 'road', label: 'De vía' },
          ]}
        />
      </div>

      <ErrorMessage error={list.error} />
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_400px]">
        <LayerCard className="overflow-hidden">
          {!list.data && (
            <div className="p-5">
              <Loading />
            </div>
          )}
          {list.data?.items.length === 0 && <p className="p-5 text-kumo-subtle">Ningún incidente.</p>}
          {list.data && list.data.items.length > 0 && (
            <div role="list" aria-label="Incidentes">
              <div
                role="row"
                className="hidden grid-cols-[minmax(0,1.6fr)_120px_minmax(0,1.2fr)_130px] gap-4 border-b border-kumo-line bg-kumo-elevated px-4 py-2 text-sm text-kumo-subtle md:grid"
              >
                {[
                  ['incidente', 'Incidente'],
                  ['vehiculo', 'Vehículo'],
                  ['cuando', 'Dónde y cuándo'],
                  ['estado', 'Estado'],
                ].map(([column = '', label = '']) => (
                  <span
                    key={column}
                    role="columnheader"
                    aria-sort={sortState(column, params.orden, '-cuando').ariaSort}
                  >
                    <SortButton
                      column={column}
                      label={label}
                      sort={params.orden}
                      defaultSort="-cuando"
                      onSort={(value) => setParam('orden', value)}
                    />
                  </span>
                ))}
              </div>
              {sortRows(list.data.items, params.orden, INCIDENT_SORTS).map((incident) => (
                <IncidentRow
                  key={incident.id}
                  incident={incident}
                  now={now}
                  selected={incident.id === selectedId}
                  onSelect={() => setParam('id', String(incident.id))}
                />
              ))}
            </div>
          )}
        </LayerCard>
        {selectedId !== null && <IncidentPanel id={selectedId} canManage={canManage} now={now} />}
      </div>

      <ReportIncidentDialog
        open={reporting}
        onOpenChange={setReporting}
        onReported={(incident) => {
          setParam('estado', '')
          setParam('id', String(incident.id))
        }}
      />
    </div>
  )
}

function Count({ label, n }: { label: string; n: number | undefined }) {
  return (
    <span className="inline-flex gap-1">
      {label}
      {n !== undefined && <span className="text-kumo-subtle">{n}</span>}
    </span>
  )
}

function IncidentRow({
  incident,
  now,
  selected,
  onSelect,
}: {
  incident: Incident
  now: Date
  selected: boolean
  onSelect: () => void
}) {
  const status = incident.status ? INCIDENT_STATUS[incident.status] : null
  const note =
    incident.status === 'pending'
      ? formatAgo(incident.occurred_at, now)
      : incident.status === 'ordered'
        ? incident.work_order?.code
        : incident.stopped_minutes !== null
          ? formatDuration(incident.stopped_minutes)
          : null
  return (
    <button
      type="button"
      role="listitem"
      aria-pressed={selected}
      onClick={onSelect}
      className={cn(
        'grid w-full gap-x-4 gap-y-1 border-b border-kumo-hairline px-4 py-3 text-left last:border-b-0 md:grid-cols-[minmax(0,1.6fr)_120px_minmax(0,1.2fr)_130px] md:items-center',
        selected ? 'bg-kumo-info-tint' : 'hover:bg-kumo-tint',
      )}
    >
      <span className="min-w-0">
        <IncidentBadge kind={incident.incident_kind} severity={incident.severity} />
        <span className="mt-1 block truncate text-sm text-kumo-subtle">{incident.detail}</span>
      </span>
      <span>
        <PlateChip plate={incident.vehicle.plate} type={incident.vehicle.type} size="sm" />
      </span>
      <span className="min-w-0 text-sm">
        <span className="block truncate">{whereOf(incident)}</span>
        <span className="text-kumo-subtle">{when(incident.occurred_at, now)}</span>
      </span>
      <span className="text-sm">
        {status && (
          <span className="flex items-center gap-1.5">
            <Icon name={status.icon} size={14} />
            {status.label}
          </span>
        )}
        {note && <span className="text-kumo-subtle">{note}</span>}
      </span>
    </button>
  )
}

function IncidentPanel({ id, canManage, now }: { id: number; canManage: boolean; now: Date }) {
  const detail = useQuery({
    queryKey: ['incidents', id],
    queryFn: () => api<IncidentDetail>(`/incidents/${id}`),
  })
  if (detail.error) return <ErrorMessage error={detail.error} />
  if (!detail.data) return <Loading />
  const incident = detail.data
  const mechanical = !isRoad(incident.incident_kind)
  const wear = incident.services.filter((s) => s.status !== 'ok').slice(0, 2)

  return (
    <LayerCard aria-label={`Detalle de ${incident.code}`} className="space-y-4 p-5 xl:sticky xl:top-6">
      <div className="space-y-2">
        <IncidentBadge kind={incident.incident_kind} severity={incident.severity} />
        <p className="text-kumo-strong">{incident.detail}</p>
      </div>

      <dl className="grid grid-cols-[100px_1fr] gap-x-3 gap-y-2 text-sm">
        <Field label="Vehículo">
          <PlateChip
            plate={incident.vehicle.plate}
            type={incident.vehicle.type}
            size="sm"
            href={`/vehiculos/${incident.vehicle.id}`}
          />{' '}
          {incident.vehicle.make} {incident.vehicle.model} {incident.vehicle.year}
        </Field>
        <Field label="Dónde">{whereOf(incident)}</Field>
        <Field label="Cuándo">
          {when(incident.occurred_at, now)}
          {incident.stopped_minutes !== null && ` · ${formatDuration(incident.stopped_minutes)} detenido`}
        </Field>
        <Field label="Reportó">{incident.reported_by || (incident.source ? SOURCE[incident.source] : '—')}</Field>
      </dl>

      {mechanical && wear.length > 0 && (
        <div className="space-y-3 rounded-lg bg-kumo-recessed p-4">
          <p className="text-xs font-medium text-kumo-subtle">Mantenimiento</p>
          {wear.map((service) => (
            <WearBar
              key={service.plan_id}
              service={service}
              compact
              icon={service.kind === 'tires' ? 'llanta' : 'desgaste'}
            />
          ))}
        </div>
      )}

      {incident.status === 'pending' && mechanical && canManage && (
        <IncidentDecision key={incident.id} incident={incident} />
      )}
      {incident.status === 'pending' && !mechanical && (
        <Muted>{incident.cleared_at ? 'Despejado' : 'Sigue en la vía'}</Muted>
      )}
      {incident.status === 'ordered' && incident.work_order && (
        <div className="flex items-center gap-3 rounded-lg bg-kumo-recessed p-4">
          <Icon name="orden-de-trabajo" size={18} className="text-kumo-subtle" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-kumo-strong">{incident.work_order.code}</p>
            <p className="text-sm text-kumo-subtle">
              {ORDER_STATUS[incident.work_order.status]} · {incident.work_order.assignee_name ?? 'sin mecánico'}
            </p>
          </div>
          <LinkButton href={`/ordenes/${incident.work_order.id}`} size="sm">
            Abrir
          </LinkButton>
        </div>
      )}
      {incident.status === 'closed' && (
        <div className="flex items-start gap-3 rounded-lg bg-kumo-recessed p-4">
          <Icon name="al-dia" size={18} className="rb-ink-al-dia" />
          <div>
            <p className="font-medium text-kumo-strong">Cerrado</p>
            {incident.resolution && <p className="text-sm text-kumo-subtle">{incident.resolution}</p>}
          </div>
        </div>
      )}
    </LayerCard>
  )
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-kumo-subtle">{label}</dt>
      <dd className="text-kumo-strong">{children}</dd>
    </>
  )
}
