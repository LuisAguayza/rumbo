import type { Trip } from '../api/types'
import { formatDateTime, formatKm } from '../lib/format'
import { Badge } from './Badge'
import { EmptyRow, LoadingRow, SortableTh, Table, TableBody, TableHead, Td, Tr } from './Table'
import { TRIP_DEFAULT_SORT } from '../lib/sort'
import { Link } from './ui'

/** Los viajes de un vehículo o de un conductor, en sus pestañas. */
export function TripTable({
  trips,
  show = 'all',
  sort,
  onSort,
}: {
  trips?: Trip[]
  show?: 'all' | 'vehicle' | 'driver'
  sort: string
  onSort: (sort: string) => void
}) {
  const columns = show === 'all' ? 6 : 5
  const header = (column: string, label: string, className?: string) => (
    <SortableTh
      column={column}
      label={label}
      sort={sort}
      defaultSort={TRIP_DEFAULT_SORT}
      onSort={onSort}
      className={className}
    />
  )
  return (
    <Table>
      <TableHead>
        {header('salida', 'Salida')}
        {show !== 'vehicle' && header('vehiculo', 'Vehículo')}
        {show !== 'driver' && header('conductor', 'Conductor')}
        {header('ruta', 'Ruta')}
        {header('llegada', 'Llegada')}
        {header('km', 'Recorrido', 'text-right')}
      </TableHead>
      <TableBody>
        {trips === undefined && <LoadingRow colSpan={columns} />}
        {trips?.length === 0 && <EmptyRow colSpan={columns}>Sin viajes registrados.</EmptyRow>}
        {trips?.map((trip) => (
          <Tr key={trip.id}>
            <Td>{formatDateTime(trip.departed_at)}</Td>
            {show !== 'vehicle' && (
              <Td>
                <Link href={`/vehiculos/${trip.vehicle_id}`}>{trip.plate}</Link>
              </Td>
            )}
            {show !== 'driver' && (
              <Td>
                <Link href={`/conductores/${trip.driver_id}`}>{trip.driver_name}</Link>
              </Td>
            )}
            <Td>
              {trip.origin} → {trip.destination}
            </Td>
            <Td>{trip.arrived_at ? formatDateTime(trip.arrived_at) : <Badge>En ruta</Badge>}</Td>
            <Td className="text-right">{trip.distance_km === null ? '—' : formatKm(trip.distance_km)}</Td>
          </Tr>
        ))}
      </TableBody>
    </Table>
  )
}
