import { cn } from '@cloudflare/kumo'
import { CaretDownIcon, CaretRightIcon } from '@phosphor-icons/react'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Fragment, useState, type FormEvent, type ReactNode } from 'react'
import { Link as RouterLink } from 'react-router'
import { api } from '../api/client'
import type { Trip, TripDetail, TripPage } from '../api/types'
import { useCanManageFleet } from '../auth/context'
import { Badge } from '../components/Badge'
import { PageTitle } from '../components/PageHeader'
import { PAGE_SIZE, Pagination } from '../components/Pagination'
import { RegisterTripDialog } from '../components/RegisterTripDialog'
import { Segmented } from '../components/Segmented'
import { EmptyRow, LoadingRow, SortableTh, Table, TableBody, TableHead, Td, Tr } from '../components/Table'
import { Button, ErrorMessage, Input, Loading, SearchInput, Select } from '../components/ui'
import {
  formatDate,
  formatDateTime,
  formatKm,
  formatTime,
  formatWeight,
  inputToIso,
  nowForInput,
  todayInEcuador,
} from '../lib/format'
import { formatDuration } from '../lib/fleet'
import { bases } from '../lib/labels'
import { invalidateFleet } from '../lib/queries'
import { TRIP_DEFAULT_SORT, TRIP_SORTS, apiSort } from '../lib/sort'
import { useUrlState } from '../lib/useUrlState'
import { Icon, IncidentBadge, PlateChip } from '../rumbo/components'

// Los días hacia atrás de cada período; «todo» no filtra.
const PERIODS = [
  { value: '30', label: 'Últimos 30 días', days: 30 },
  { value: '7', label: 'Últimos 7 días', days: 7 },
  { value: '180', label: 'Últimos 6 meses', days: 180 },
  { value: 'todo', label: 'Desde el inicio', days: null },
]

const DEFAULT_SORT = TRIP_DEFAULT_SORT

function daysAgo(days: number): string {
  const today = new Date(`${todayInEcuador()}T00:00:00Z`)
  return new Date(today.getTime() - (days - 1) * 86_400_000).toISOString().slice(0, 10)
}

/** La llegada: la hora sola si llegó el mismo día que salió. */
function arrival(trip: Trip): string {
  if (!trip.arrived_at) return ''
  return formatDate(trip.arrived_at) === formatDate(trip.departed_at)
    ? formatTime(trip.arrived_at)
    : formatDateTime(trip.arrived_at)
}

export function TripsPage() {
  const canManage = useCanManageFleet()
  const [params, setParam] = useUrlState(['estado', 'sede', 'periodo', 'q', 'orden'] as const)
  const [page, setPage] = useState(1)
  const [registering, setRegistering] = useState(false)
  // Los viajes abiertos debajo de su fila.
  const [expanded, setExpanded] = useState<Set<number>>(new Set())

  function toggle(id: number) {
    setExpanded((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const period = PERIODS.find((p) => p.value === (params.periodo || '30')) ?? PERIODS[0]
  const sort = params.orden || DEFAULT_SORT
  const query = {
    status: params.estado,
    base: params.sede,
    q: params.q,
    from: period?.days ? daysAgo(period.days) : '',
    ...apiSort(sort, TRIP_SORTS),
    page,
    page_size: PAGE_SIZE,
  }
  const trips = useQuery({
    queryKey: ['trips', 'list', query],
    queryFn: () => api<TripPage>('/trips', { params: query }),
    placeholderData: keepPreviousData,
  })

  // Cambiar un filtro vuelve a la primera página.
  function filter(key: 'estado' | 'sede' | 'periodo' | 'q' | 'orden', value: string) {
    setParam(key, value)
    setPage(1)
  }

  const counts = trips.data?.counts
  const header = (column: string, label: string, className?: string) => (
    <SortableTh
      column={column}
      label={label}
      sort={params.orden}
      defaultSort={DEFAULT_SORT}
      onSort={(value) => filter('orden', value)}
      className={className}
    />
  )

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <PageTitle icon="viajes">Viajes</PageTitle>
        {canManage && (
          <Button variant="primary" icon={<Icon name="crear" />} onClick={() => setRegistering(true)}>
            Registrar salida
          </Button>
        )}
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Segmented
          label="Estado"
          value={params.estado}
          onChange={(value) => filter('estado', value)}
          segments={[
            { value: '', label: <Count label="Todos" n={counts?.all} /> },
            { value: 'open', label: <Count label="En ruta" n={counts?.open} /> },
            { value: 'closed', label: <Count label="Cerrados" n={counts?.closed} /> },
          ]}
        />
        <Segmented
          label="Sede"
          value={params.sede}
          onChange={(value) => filter('sede', value)}
          segments={[{ value: '', label: 'Ambas sedes' }, ...bases.map((base) => ({ value: base, label: base }))]}
        />
        <Select
          aria-label="Período"
          className="w-44"
          value={params.periodo || '30'}
          onChange={(value) => filter('periodo', value === '30' ? '' : value)}
          options={PERIODS.map((p) => ({ value: p.value, label: p.label }))}
        />
        <div className="w-72">
          <SearchInput
            aria-label="Buscar viaje"
            placeholder="Placa, conductor, cliente o carga"
            value={params.q}
            onChange={(e) => filter('q', e.target.value)}
          />
        </div>
      </div>

      <ErrorMessage error={trips.error} />
      <Table>
        <TableHead>
          {header('salida', 'Salida')}
          {header('vehiculo', 'Vehículo')}
          {header('conductor', 'Conductor')}
          {header('ruta', 'Ruta')}
          {header('cliente', 'Cliente', 'hidden xl:table-cell')}
          {header('peso', 'Peso', 'hidden text-right xl:table-cell')}
          {header('llegada', 'Llegada')}
          {header('km', 'Recorrido', 'text-right')}
        </TableHead>
        <TableBody>
          {trips.isPending && <LoadingRow colSpan={8} />}
          {trips.data?.items.length === 0 && <EmptyRow colSpan={8}>Ningún viaje coincide.</EmptyRow>}
          {trips.data?.items.map((trip) => {
            const open = expanded.has(trip.id)
            return (
              <Fragment key={trip.id}>
                <Tr
                  onClick={() => toggle(trip.id)}
                  className={cn('cursor-pointer hover:bg-kumo-tint', open && 'bg-kumo-elevated [&>td]:border-b-0')}
                >
                  <Td>
                    {/* El botón deja abrir el viaje con el teclado; la fila entera también lo abre. */}
                    <button
                      type="button"
                      aria-expanded={open}
                      className="inline-flex items-center gap-2 text-left"
                      onClick={(event) => {
                        event.stopPropagation()
                        toggle(trip.id)
                      }}
                    >
                      {open ? <CaretDownIcon size={12} /> : <CaretRightIcon size={12} />}
                      {formatDateTime(trip.departed_at)}
                    </button>
                  </Td>
                  <Td>
                    <PlateChip plate={trip.plate} size="sm" />
                  </Td>
                  <Td className="max-w-44 truncate">{trip.driver_name}</Td>
                  <Td>
                    {trip.origin} → {trip.destination}
                  </Td>
                  <Td className="hidden max-w-44 truncate xl:table-cell">
                    {trip.client || <span className="text-kumo-subtle">—</span>}
                  </Td>
                  <Td className="hidden text-right xl:table-cell">
                    {trip.weight_kg ? formatWeight(trip.weight_kg) : '—'}
                  </Td>
                  <Td>{trip.arrived_at ? arrival(trip) : <Badge tone="info">En ruta</Badge>}</Td>
                  <Td className="text-right">{trip.distance_km === null ? '—' : formatKm(trip.distance_km)}</Td>
                </Tr>
                {open && (
                  <Tr className="bg-kumo-elevated">
                    <Td colSpan={8} className="whitespace-normal p-0">
                      <TripPanel id={trip.id} canClose={canManage} />
                    </Td>
                  </Tr>
                )}
              </Fragment>
            )
          })}
        </TableBody>
      </Table>
      <Pagination data={trips.data} onChange={setPage} />

      <RegisterTripDialog
        open={registering}
        onOpenChange={setRegistering}
        onRegistered={(trip) => setExpanded((current) => new Set(current).add(trip.id))}
      />
    </div>
  )
}

function Count({ label, n }: { label: string; n: number | undefined }) {
  return (
    <span className="inline-flex gap-1">
      {label}
      {n !== undefined && <span className="text-kumo-subtle">{n.toLocaleString('es-EC')}</span>}
    </span>
  )
}

function useTrip(id: number | null) {
  return useQuery({
    queryKey: ['trips', id],
    queryFn: () => api<TripDetail>(`/trips/${id}`),
    enabled: id !== null,
  })
}

function TripPanel({ id, canClose }: { id: number; canClose: boolean }) {
  const trip = useTrip(id)
  if (trip.error) return <ErrorMessage error={trip.error} />
  if (!trip.data) return <Loading />
  const t = trip.data
  const minutes = t.arrived_at
    ? Math.round((new Date(t.arrived_at).getTime() - new Date(t.departed_at).getTime()) / 60_000)
    : null

  return (
    <div role="region" aria-label={`Viaje de ${t.plate}`} className="space-y-6 px-5 py-4">
      <div className="grid gap-x-12 gap-y-6 md:grid-cols-2 xl:grid-cols-3">
        <dl className="grid grid-cols-[96px_minmax(0,1fr)] content-start gap-x-4 gap-y-2.5 text-sm">
          <Field label="Vehículo">
            <RouterLink to={`/vehiculos/${t.vehicle_id}`} className="hover:underline">
              {t.vehicle.make} {t.vehicle.model}
            </RouterLink>
          </Field>
          <Field label="Conductor">
            <RouterLink to={`/conductores/${t.driver_id}`} className="hover:underline">
              {t.driver_name}
            </RouterLink>
          </Field>
          <Field label="Salida">
            {formatDateTime(t.departed_at)}
            <span className="text-kumo-subtle"> · {formatKm(t.start_km)}</span>
          </Field>
          {t.arrived_at && t.end_km !== null && (
            <Field label="Llegada">
              {formatDateTime(t.arrived_at)}
              <span className="text-kumo-subtle"> · {formatKm(t.end_km)}</span>
            </Field>
          )}
          {t.distance_km !== null && minutes !== null && (
            <Field label="Recorrido">
              {formatKm(t.distance_km)} en {formatDuration(minutes)}
            </Field>
          )}
        </dl>

        <dl className="grid grid-cols-[96px_minmax(0,1fr)] content-start gap-x-4 gap-y-2.5 text-sm">
          <Field label="Cliente">{t.client || '—'}</Field>
          <Field label="Carga">{t.cargo || '—'}</Field>
          <Field label="Peso">{t.weight_kg > 0 ? formatWeight(t.weight_kg) : '—'}</Field>
        </dl>

        <div className="space-y-2.5 text-sm">
          <p className="text-kumo-subtle">Incidentes</p>
          {t.incidents.length === 0 && <p className="text-kumo-strong">Ninguno</p>}
          {t.incidents.map((incident) => (
            <RouterLink
              key={incident.id}
              to={`/incidentes?id=${incident.id}`}
              className="flex flex-wrap items-center gap-x-3 gap-y-1 hover:underline"
            >
              <IncidentBadge kind={incident.incident_kind} severity={incident.severity} />
              <span className="text-kumo-subtle">
                {incident.place} · {formatTime(incident.occurred_at)}
              </span>
            </RouterLink>
          ))}
        </div>
      </div>

      {!t.arrived_at && canClose && <CloseTripForm trip={t} />}
    </div>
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

function CloseTripForm({ trip }: { trip: Trip }) {
  const queryClient = useQueryClient()
  const [arrivedAt, setArrivedAt] = useState(nowForInput())
  const [endKm, setEndKm] = useState('')

  const close = useMutation({
    mutationFn: () =>
      api<Trip>(`/trips/${trip.id}/close`, {
        method: 'POST',
        body: { arrived_at: inputToIso(arrivedAt), end_km: Number(endKm) },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['trips'] })
      queryClient.invalidateQueries({ queryKey: ['vehicles'] })
      queryClient.invalidateQueries({ queryKey: ['maintenance'] })
      queryClient.invalidateQueries({ queryKey: ['live'] })
      invalidateFleet(queryClient)
    },
  })

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    close.mutate()
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3 border-t border-kumo-line pt-5">
      <ErrorMessage error={close.error} />
      <div className="flex flex-wrap items-end gap-4">
        <div className="w-60">
          <Input
            label="Llegada"
            type="datetime-local"
            required
            value={arrivedAt}
            onChange={(e) => setArrivedAt(e.target.value)}
          />
        </div>
        <div className="w-44">
          <Input
            label="Km de llegada"
            type="number"
            min={trip.start_km}
            required
            value={endKm}
            onChange={(e) => setEndKm(e.target.value)}
          />
        </div>
        <Button type="submit" variant="primary" loading={close.isPending}>
          Cerrar viaje
        </Button>
        <span className="pb-2 text-sm text-kumo-subtle">Salió con {formatKm(trip.start_km)}</span>
      </div>
    </form>
  )
}
