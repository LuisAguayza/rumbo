import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { useParams } from 'react-router'
import { api } from '../api/client'
import type { Assignment, Driver, Page, Trip } from '../api/types'
import { useCanManageFleet } from '../auth/context'
import { Badge } from '../components/Badge'
import { useBreadcrumbs } from '../components/useBreadcrumbs'
import { DescriptionItem, DescriptionList } from '../components/DescriptionList'
import { LicenseBadge } from '../components/LicenseBadge'
import { PageHeader } from '../components/PageHeader'
import { PAGE_SIZE, Pagination } from '../components/Pagination'
import { EmptyRow, LoadingRow, SortableTh, Table, TableBody, TableHead, Td, Tr } from '../components/Table'
import { TripTable } from '../components/TripTable'
import { ASSIGNMENT_SORTS, TRIP_SORTS, apiSort, sortRows } from '../lib/sort'
import { Card, ErrorMessage, Link, LinkButton, Loading, SectionTitle } from '../components/ui'
import { formatDate } from '../lib/format'

export function DriverDetailPage() {
  const driverId = Number(useParams().id)
  const canManage = useCanManageFleet()
  const driver = useQuery({
    queryKey: ['drivers', driverId],
    queryFn: () => api<Driver>(`/drivers/${driverId}`),
  })
  useBreadcrumbs(driver.data ? [{ label: driver.data.full_name }] : [])

  if (driver.error) return <ErrorMessage error={driver.error} />
  if (!driver.data) return <Loading />
  const d = driver.data

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader
        title={
          <>
            {d.full_name}
            {!d.active && <Badge>Inactivo</Badge>}
            <LicenseBadge driver={d} />
          </>
        }
        actions={canManage && <LinkButton href={`/conductores/${d.id}/editar`}>Editar</LinkButton>}
      />
      <Card>
        <DescriptionList>
          <DescriptionItem label="Cédula">{d.cedula}</DescriptionItem>
          <DescriptionItem label="Teléfono">{d.phone || '—'}</DescriptionItem>
          <DescriptionItem label="Licencia">Tipo {d.license_type}</DescriptionItem>
          <DescriptionItem label="Vence">{formatDate(d.license_expires_on)}</DescriptionItem>
          <DescriptionItem label="Sede">{d.base}</DescriptionItem>
        </DescriptionList>
      </Card>
      <DriverAssignments driverId={d.id} />
      <DriverTrips driverId={d.id} />
    </div>
  )
}

function DriverAssignments({ driverId }: { driverId: number }) {
  const assignments = useQuery({
    queryKey: ['drivers', driverId, 'assignments'],
    queryFn: () => api<Assignment[]>(`/drivers/${driverId}/assignments`),
  })
  const [sort, setSort] = useState('')

  return (
    <div className="space-y-3">
      <SectionTitle>Vehículos asignados</SectionTitle>
      <ErrorMessage error={assignments.error} />
      <Table>
        <TableHead>
          {[
            ['placa', 'Placa'],
            ['desde', 'Desde'],
            ['hasta', 'Hasta'],
          ].map(([column = '', label = '']) => (
            <SortableTh key={column} column={column} label={label} sort={sort} onSort={setSort} />
          ))}
        </TableHead>
        <TableBody>
          {assignments.isPending && <LoadingRow colSpan={3} />}
          {assignments.data?.length === 0 && <EmptyRow colSpan={3}>Nunca tuvo un vehículo asignado.</EmptyRow>}
          {sortRows(assignments.data ?? [], sort, ASSIGNMENT_SORTS).map((assignment) => (
            <Tr key={assignment.id}>
              <Td>
                <Link href={`/vehiculos/${assignment.vehicle_id}`}>{assignment.plate}</Link>
              </Td>
              <Td>{formatDate(assignment.starts_on)}</Td>
              <Td>{assignment.ends_on ? formatDate(assignment.ends_on) : 'Vigente'}</Td>
            </Tr>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}

function DriverTrips({ driverId }: { driverId: number }) {
  const [page, setPage] = useState(1)
  const [sort, setSort] = useState('')
  const trips = useQuery({
    queryKey: ['trips', { driver: driverId }, sort, page],
    queryFn: () =>
      api<Page<Trip>>('/trips', {
        params: { driver_id: driverId, ...apiSort(sort, TRIP_SORTS), page, page_size: PAGE_SIZE },
      }),
    placeholderData: keepPreviousData,
  })

  return (
    <div className="space-y-3">
      <SectionTitle>Viajes</SectionTitle>
      <ErrorMessage error={trips.error} />
      <div>
        <TripTable
          trips={trips.data?.items}
          show="driver"
          sort={sort}
          onSort={(value) => {
            setSort(value)
            setPage(1)
          }}
        />
        <Pagination data={trips.data} onChange={setPage} />
      </div>
    </div>
  )
}
