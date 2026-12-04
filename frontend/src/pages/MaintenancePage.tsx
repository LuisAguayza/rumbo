import { Table as KumoTable } from '@cloudflare/kumo'
import { CaretDownIcon, CaretRightIcon } from '@phosphor-icons/react'
import { Fragment, useState, type ReactNode } from 'react'
import type { FleetOrder, FleetVehicle, MaintenanceStatus, ServiceView } from '../api/types'
import { useCanManageFleet } from '../auth/context'
import { PageTitle } from '../components/PageHeader'
import { Pagination } from '../components/Pagination'
import { Segmented } from '../components/Segmented'
import { EmptyRow, LoadingRow, SortableTh, Table, TableBody, TableHead, Td, Th, Tr } from '../components/Table'
import { Button, ErrorMessage, Link, LinkButton, SearchInput, Select } from '../components/ui'
import { formatDate, formatKm } from '../lib/format'
import { serviceDetail, wearRatio } from '../lib/fleet'
import { bases } from '../lib/labels'
import { useFleet } from '../lib/queries'
import { useUrlState } from '../lib/useUrlState'
import { PlateChip, ServiceStatus, VehicleState } from '../rumbo/components'

/** Un servicio de un vehículo: una fila de la tabla. */
type Row = {
  vehicle: FleetVehicle
  service: ServiceView
  order: FleetOrder | null
}

type Grouping = 'estado' | 'vehiculo' | 'servicio' | 'no'

const GROUPINGS: { value: string; label: string }[] = [
  { value: 'estado', label: 'Agrupar por estado' },
  { value: 'vehiculo', label: 'Agrupar por vehículo' },
  { value: 'servicio', label: 'Agrupar por servicio' },
  { value: 'no', label: 'Sin agrupar' },
]

const STATUSES: MaintenanceStatus[] = ['overdue', 'due_soon', 'ok']
const RANK: Record<MaintenanceStatus, number> = {
  overdue: 0,
  due_soon: 1,
  ok: 2,
}
const ROWS_PER_PAGE = 25

/** Lo más urgente primero: el estado y, dentro de él, lo más gastado de su intervalo. */
function byUrgency(a: Row, b: Row): number {
  return RANK[a.service.status] - RANK[b.service.status] || wearRatio(b.service) - wearRatio(a.service)
}

const SORTS: Record<string, (a: Row, b: Row) => number> = {
  vehiculo: (a, b) => a.vehicle.plate.localeCompare(b.vehicle.plate),
  servicio: (a, b) => a.service.kind_label.localeCompare(b.service.kind_label),
  estado: byUrgency,
  // Lo que falta: de lo más gastado a lo más nuevo.
  falta: (a, b) => wearRatio(b.service) - wearRatio(a.service),
  proximo: (a, b) =>
    (a.service.next_due_on ?? '9999').localeCompare(b.service.next_due_on ?? '9999') ||
    (a.service.next_due_km ?? Infinity) - (b.service.next_due_km ?? Infinity),
  ultima: (a, b) => a.service.last_done_on.localeCompare(b.service.last_done_on),
}
const DEFAULT_SORT = 'estado'

function matches(row: Row, q: string): boolean {
  const needle = q.trim().toLowerCase()
  if (!needle) return true
  return [row.vehicle.plate, row.vehicle.make, row.vehicle.model].some((text) => text.toLowerCase().includes(needle))
}

type Group = { key: string; title: ReactNode; rows: Row[] }

function groupRows(rows: Row[], grouping: Grouping): Group[] {
  const groups = new Map<string, Group>()
  for (const row of rows) {
    const key =
      grouping === 'estado' ? row.service.status : grouping === 'vehiculo' ? String(row.vehicle.id) : row.service.kind
    if (!groups.has(key)) groups.set(key, { key, title: groupTitle(row, grouping), rows: [] })
    groups.get(key)?.rows.push(row)
  }
  const list = [...groups.values()]
  if (grouping === 'estado')
    return list.sort((a, b) => RANK[a.key as MaintenanceStatus] - RANK[b.key as MaintenanceStatus])
  // Primero el grupo con lo más urgente.
  const worst = (group: Group) => [...group.rows].sort(byUrgency)[0] as Row
  return list.sort((a, b) => byUrgency(worst(a), worst(b)))
}

function groupTitle(row: Row, grouping: Grouping): ReactNode {
  if (grouping === 'estado') return { overdue: 'Vencidos', due_soon: 'Por vencer', ok: 'Al día' }[row.service.status]
  if (grouping === 'servicio') return row.service.kind_label
  const v = row.vehicle
  return (
    <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
      <PlateChip plate={v.plate} type={v.type} size="sm" />
      <span className="font-normal text-kumo-subtle">
        {v.make} {v.model} · {v.base} · {formatKm(v.odometer_km)}
      </span>
      {v.state !== 'operational' && <VehicleState state={v.state} />}
    </span>
  )
}

export function MaintenancePage() {
  const canManage = useCanManageFleet()
  // Se puede llegar ya filtrado: «Ver los 20» de «Hoy» abre /mantenimiento?estado=overdue.
  const [params, setParam] = useUrlState(['estado', 'sede', 'q', 'agrupar', 'orden'] as const)
  const [page, setPage] = useState(1)
  // Los grupos que se abrieron o plegaron a mano; los demás siguen su estado inicial.
  const [toggled, setToggled] = useState<Record<string, boolean>>({})
  const fleet = useFleet()

  const grouping = (params.agrupar || 'estado') as Grouping
  const all: Row[] = (fleet.data?.vehicles ?? [])
    .filter((v) => v.state !== 'retired')
    .flatMap((vehicle) =>
      vehicle.services.map((service) => ({
        vehicle,
        service,
        order: vehicle.open_orders.find((o) => o.plan_id === service.plan_id) ?? null,
      })),
    )
  const inScope = all.filter((row) => (!params.sede || row.vehicle.base === params.sede) && matches(row, params.q))
  const counts = Object.fromEntries(STATUSES.map((s) => [s, inScope.filter((row) => row.service.status === s).length]))
  const shown = inScope.filter((row) => !params.estado || row.service.status === params.estado)
  const sort = params.orden || DEFAULT_SORT
  const compare = SORTS[sort.replace(/^-/, '')] ?? byUrgency
  const sorted = [...shown].sort((a, b) => (sort.startsWith('-') ? -1 : 1) * compare(a, b) || byUrgency(a, b))
  const groups = grouping === 'no' ? [] : groupRows(sorted, grouping)

  // Abiertos al empezar: por estado, lo que no está al día; por vehículo o servicio, ninguno.
  const openByDefault = (group: Group) => grouping === 'estado' && group.key !== 'ok'
  const isOpen = (group: Group) => toggled[group.key] ?? openByDefault(group)
  const anyOpen = groups.some(isOpen)

  function filter(key: 'estado' | 'sede' | 'q' | 'orden', value: string) {
    setParam(key, value)
    setPage(1)
  }

  // Las columnas que repiten el grupo se quitan.
  const columns = [
    grouping !== 'vehiculo' && { column: 'vehiculo', label: 'Vehículo' },
    grouping !== 'servicio' && { column: 'servicio', label: 'Servicio' },
    grouping !== 'estado' && { column: 'estado', label: 'Estado' },
    { column: 'falta', label: 'Falta' },
    { column: 'proximo', label: 'Próximo' },
    { column: 'ultima', label: 'Última vez' },
  ].filter((c): c is { column: string; label: string } => Boolean(c))
  const span = columns.length + 1

  const pageRows = sorted.slice((page - 1) * ROWS_PER_PAGE, page * ROWS_PER_PAGE)

  return (
    <div>
      <div className="mb-6">
        <PageTitle icon="mantenimiento">Mantenimiento</PageTitle>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Segmented
          label="Estado"
          value={params.estado}
          onChange={(value) => filter('estado', value)}
          segments={[
            {
              value: '',
              label: <Count label="Todos" n={fleet.data ? inScope.length : undefined} />,
            },
            {
              value: 'overdue',
              label: <Count label="Vencidos" n={counts.overdue} />,
            },
            {
              value: 'due_soon',
              label: <Count label="Por vencer" n={counts.due_soon} />,
            },
            { value: 'ok', label: <Count label="Al día" n={counts.ok} /> },
          ]}
        />
        <Segmented
          label="Sede"
          value={params.sede}
          onChange={(value) => filter('sede', value)}
          segments={[{ value: '', label: 'Ambas sedes' }, ...bases.map((base) => ({ value: base, label: base }))]}
        />
        <div className="w-44">
          <SearchInput
            aria-label="Buscar vehículo"
            placeholder="Placa o modelo"
            value={params.q}
            onChange={(e) => filter('q', e.target.value)}
          />
        </div>
        <div className="flex items-center gap-2">
          <Select
            aria-label="Agrupar"
            className="w-48"
            value={grouping}
            onChange={(value) => {
              setParam('agrupar', value === 'estado' ? '' : value)
              setToggled({})
              setPage(1)
            }}
            options={GROUPINGS}
          />
          {grouping !== 'no' && groups.length > 0 && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setToggled(Object.fromEntries(groups.map((g) => [g.key, !anyOpen])))}
            >
              {anyOpen ? 'Plegar todo' : 'Abrir todo'}
            </Button>
          )}
        </div>
      </div>

      <ErrorMessage error={fleet.error} />
      <Table>
        <TableHead>
          {columns.map((c) => (
            <SortableTh
              key={c.column}
              column={c.column}
              label={c.label}
              sort={params.orden}
              defaultSort={DEFAULT_SORT}
              onSort={(value) => filter('orden', value)}
            />
          ))}
          <Th>
            <span className="sr-only">Acción</span>
          </Th>
        </TableHead>
        <TableBody>
          {!fleet.data && <LoadingRow colSpan={span} />}
          {fleet.data && sorted.length === 0 && <EmptyRow colSpan={span}>Ningún servicio coincide.</EmptyRow>}
          {grouping === 'no'
            ? pageRows.map((row) => (
                <ServiceRow key={row.service.plan_id} row={row} grouping={grouping} canManage={canManage} />
              ))
            : groups.map((group) => (
                <Fragment key={group.key}>
                  <GroupRow
                    group={group}
                    span={span}
                    byStatus={grouping === 'estado'}
                    open={isOpen(group)}
                    onToggle={() =>
                      setToggled((current) => ({
                        ...current,
                        [group.key]: !isOpen(group),
                      }))
                    }
                  />
                  {isOpen(group) &&
                    group.rows.map((row) => (
                      <ServiceRow key={row.service.plan_id} row={row} grouping={grouping} canManage={canManage} />
                    ))}
                </Fragment>
              ))}
        </TableBody>
      </Table>
      {grouping === 'no' && (
        <Pagination
          data={{
            items: pageRows,
            total: sorted.length,
            page,
            page_size: ROWS_PER_PAGE,
          }}
          onChange={setPage}
        />
      )}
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

/** La cabecera de un grupo: se abre y se pliega; dice cuántos hay en cada estado. */
const COUNT_WORD: Record<MaintenanceStatus, [string, string]> = {
  overdue: ['vencido', 'vencidos'],
  due_soon: ['por vencer', 'por vencer'],
  ok: ['al día', 'al día'],
}

function GroupRow({
  group,
  span,
  open,
  onToggle,
  byStatus,
}: {
  group: Group
  span: number
  open: boolean
  onToggle: () => void
  byStatus: boolean
}) {
  const n = (status: MaintenanceStatus) => group.rows.filter((row) => row.service.status === status).length
  return (
    <Tr className="bg-kumo-elevated">
      <KumoTable.Cell colSpan={span}>
        <button
          type="button"
          aria-expanded={open}
          onClick={onToggle}
          className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 text-left"
        >
          <span className="inline-flex items-center gap-2 font-medium text-kumo-strong">
            {open ? <CaretDownIcon size={14} /> : <CaretRightIcon size={14} />}
            {group.title}
          </span>
          {byStatus ? (
            <span className="text-sm text-kumo-subtle">{group.rows.length}</span>
          ) : (
            <span className="inline-flex items-center gap-3 text-sm text-kumo-subtle">
              {STATUSES.map((status) =>
                n(status) ? (
                  <span key={status} className="inline-flex items-center gap-1.5">
                    <ServiceStatus status={status} compact />
                    {n(status)} {COUNT_WORD[status][n(status) === 1 ? 0 : 1]}
                  </span>
                ) : null,
              )}
            </span>
          )}
        </button>
      </KumoTable.Cell>
    </Tr>
  )
}

function ServiceRow({ row, grouping, canManage }: { row: Row; grouping: Grouping; canManage: boolean }) {
  const { vehicle, service, order } = row
  return (
    <Tr>
      {grouping !== 'vehiculo' && (
        <>
          <Td>
            <span className="inline-flex items-center gap-2">
              <PlateChip
                plate={vehicle.plate}
                type={vehicle.type}
                size="sm"
                href={`/vehiculos/${vehicle.id}/mantenimiento`}
              />
              <span className="text-kumo-subtle">{vehicle.model}</span>
            </span>
          </Td>
        </>
      )}
      {grouping !== 'servicio' && <Td>{service.kind_label}</Td>}
      {grouping !== 'estado' && (
        <Td>
          <ServiceStatus status={service.status} />
        </Td>
      )}
      <Td>{service.status === 'ok' ? <span className="text-kumo-subtle">—</span> : serviceDetail(service)}</Td>
      <Td className="text-kumo-subtle">
        {[
          service.next_due_km !== null && formatKm(service.next_due_km),
          service.next_due_on && formatDate(service.next_due_on),
        ]
          .filter(Boolean)
          .join(' · ')}
      </Td>
      <Td className="text-kumo-subtle" title={formatKm(service.last_done_km)}>
        {formatDate(service.last_done_on)}
      </Td>
      <Td className="text-right">
        {order ? (
          canManage ? (
            <LinkButton href={`/ordenes/${order.id}`} size="sm">
              Ver {order.code}
            </LinkButton>
          ) : (
            <Link href={`/ordenes/${order.id}`}>{order.code}</Link>
          )
        ) : (
          canManage &&
          service.status !== 'ok' && (
            <LinkButton href={`/ordenes/nueva?vehiculo=${vehicle.id}&plan=${service.plan_id}`} size="sm">
              Crear orden
            </LinkButton>
          )
        )}
      </Td>
    </Tr>
  )
}
