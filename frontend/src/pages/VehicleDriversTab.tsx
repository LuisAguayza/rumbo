import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { api } from '../api/client'
import type { Assignment, Driver, Page, Vehicle } from '../api/types'
import { useCanManageFleet } from '../auth/context'
import { EmptyRow, LoadingRow, SortableTh, Table, TableBody, TableHead, Td, Tr } from '../components/Table'
import { Button, Card, ErrorMessage, Input, Link, Muted, SectionTitle, Select } from '../components/ui'
import { formatDate, todayInEcuador } from '../lib/format'
import { ASSIGNMENT_SORTS, sortRows } from '../lib/sort'
import { useVehicle } from './vehicleContext'

export function VehicleDriversTab() {
  const vehicle = useVehicle()
  const canManage = useCanManageFleet()
  const queryClient = useQueryClient()

  const assignments = useQuery({
    queryKey: ['vehicles', vehicle.id, 'assignments'],
    queryFn: () => api<Assignment[]>(`/vehicles/${vehicle.id}/assignments`),
  })
  const current = assignments.data?.find((a) => a.ends_on === null)
  const [sort, setSort] = useState('')

  const endAssignment = useMutation({
    mutationFn: (id: number) => api(`/assignments/${id}/end`, { method: 'POST', body: {} }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['vehicles'] })
      queryClient.invalidateQueries({ queryKey: ['drivers'] })
    },
  })

  return (
    <div className="space-y-6">
      <ErrorMessage error={assignments.error ?? endAssignment.error} />
      <Card className="flex items-center justify-between">
        <div>
          <p className="text-sm text-kumo-subtle">Conductor actual</p>
          {current ? (
            <p className="mt-1 text-lg">
              <Link href={`/conductores/${current.driver_id}`}>{current.driver_name}</Link>
              <span className="ml-2 text-sm">
                <Muted>desde {formatDate(current.starts_on)}</Muted>
              </span>
            </p>
          ) : (
            <p className="mt-1">
              <Muted>Sin conductor asignado</Muted>
            </p>
          )}
        </div>
        {canManage && current && (
          <Button variant="secondary" onClick={() => endAssignment.mutate(current.id)}>
            Terminar asignación
          </Button>
        )}
      </Card>
      {canManage && vehicle.status !== 'retired' && <AssignForm vehicle={vehicle} />}
      <div className="space-y-3">
        <SectionTitle>Historial</SectionTitle>
        <Table>
          <TableHead>
            {[
              ['conductor', 'Conductor'],
              ['desde', 'Desde'],
              ['hasta', 'Hasta'],
            ].map(([column = '', label = '']) => (
              <SortableTh key={column} column={column} label={label} sort={sort} onSort={setSort} />
            ))}
          </TableHead>
          <TableBody>
            {assignments.isPending && <LoadingRow colSpan={3} />}
            {assignments.data?.length === 0 && <EmptyRow colSpan={3}>Nunca se le asignó un conductor.</EmptyRow>}
            {sortRows(assignments.data ?? [], sort, ASSIGNMENT_SORTS).map((assignment) => (
              <Tr key={assignment.id}>
                <Td>
                  <Link href={`/conductores/${assignment.driver_id}`}>{assignment.driver_name}</Link>
                </Td>
                <Td>{formatDate(assignment.starts_on)}</Td>
                <Td>{assignment.ends_on ? formatDate(assignment.ends_on) : 'Vigente'}</Td>
              </Tr>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}

function AssignForm({ vehicle }: { vehicle: Vehicle }) {
  const queryClient = useQueryClient()
  const [driverId, setDriverId] = useState('')
  const [startsOn, setStartsOn] = useState(todayInEcuador())

  const drivers = useQuery({
    queryKey: ['drivers', 'list', 'all'],
    queryFn: () => api<Page<Driver>>('/drivers', { params: { page_size: 100 } }),
  })
  // Un camión pesado solo lo maneja alguien con licencia tipo E.
  const eligible = drivers.data?.items.filter((d) => vehicle.type !== 'heavy_truck' || d.license_type === 'E')

  const save = useMutation({
    mutationFn: () =>
      api('/assignments', {
        method: 'POST',
        body: { driver_id: Number(driverId), vehicle_id: vehicle.id, starts_on: startsOn },
      }),
    onSuccess: () => {
      setDriverId('')
      queryClient.invalidateQueries({ queryKey: ['vehicles'] })
      queryClient.invalidateQueries({ queryKey: ['drivers'] })
    },
  })

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    save.mutate()
  }

  return (
    <Card title="Asignar conductor">
      <form onSubmit={handleSubmit} className="space-y-4">
        <ErrorMessage error={save.error} />
        <div className="grid grid-cols-3 items-end gap-4">
          <Select
            label="Conductor"
            required
            value={driverId}
            onChange={setDriverId}
            options={[
              { value: '', label: 'Elegir…' },
              ...(eligible?.map((d) => ({
                value: String(d.id),
                label: `${d.last_name}, ${d.first_name} · Tipo ${d.license_type} · ${d.base}`,
              })) ?? []),
            ]}
          />
          <Input label="Desde" type="date" required value={startsOn} onChange={(e) => setStartsOn(e.target.value)} />
          <Button type="submit" variant="primary" loading={save.isPending}>
            Asignar
          </Button>
        </div>
      </form>
    </Card>
  )
}
