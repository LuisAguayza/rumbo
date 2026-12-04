import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { api } from '../api/client'
import type { Driver, Page } from '../api/types'
import { useCanManageFleet } from '../auth/context'
import { Badge } from '../components/Badge'
import { LicenseBadge } from '../components/LicenseBadge'
import { PageHeader } from '../components/PageHeader'
import { PAGE_SIZE, Pagination } from '../components/Pagination'
import { EmptyRow, LoadingRow, SortableTh, Table, TableBody, TableHead, Td, Th, Tr } from '../components/Table'
import { Checkbox, ErrorMessage, Link, LinkButton, SearchInput, Select } from '../components/ui'
import { formatDate } from '../lib/format'
import { baseOptions } from '../lib/labels'
import { apiSort } from '../lib/sort'

// Las columnas de la tabla y las de la API. Sin orden elegido, por apellido.
const SORTS: Record<string, string> = {
  nombre: 'name',
  cedula: 'cedula',
  telefono: 'phone',
  licencia: 'license_type',
  vence: 'license_expires_on',
  sede: 'base',
}

export function DriversPage() {
  const canManage = useCanManageFleet()
  const [q, setQ] = useState('')
  const [base, setBase] = useState('')
  const [includeInactive, setIncludeInactive] = useState(false)
  const [page, setPage] = useState(1)
  const [sort, setSort] = useState('')

  const drivers = useQuery({
    queryKey: ['drivers', 'list', q, base, includeInactive, sort, page],
    queryFn: () =>
      api<Page<Driver>>('/drivers', {
        params: { q, base, include_inactive: includeInactive, ...apiSort(sort, SORTS), page, page_size: PAGE_SIZE },
      }),
    placeholderData: keepPreviousData,
  })

  // Al cambiar un filtro se vuelve a la primera página.
  function filter<T>(set: (value: T) => void) {
    return (value: T) => {
      set(value)
      setPage(1)
    }
  }

  return (
    <div>
      <PageHeader
        icon="conductores"
        title="Conductores"
        actions={
          canManage && (
            <LinkButton href="/conductores/nuevo" variant="primary">
              Nuevo conductor
            </LinkButton>
          )
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="w-80">
          <SearchInput
            aria-label="Buscar conductor"
            placeholder="Buscar por nombre o cédula"
            value={q}
            onChange={(e) => filter(setQ)(e.target.value)}
          />
        </div>
        <Select
          aria-label="Sede"
          className="w-40"
          value={base}
          onChange={filter(setBase)}
          options={[{ value: '', label: 'Todas las sedes' }, ...baseOptions]}
        />
        <Checkbox label="Incluir inactivos" checked={includeInactive} onChange={filter(setIncludeInactive)} />
      </div>
      <ErrorMessage error={drivers.error} />
      <Table>
        <TableHead>
          {[
            ['nombre', 'Nombre'],
            ['cedula', 'Cédula'],
            ['telefono', 'Teléfono'],
            ['licencia', 'Licencia'],
            ['vence', 'Vence'],
            ['sede', 'Sede'],
          ].map(([column = '', label = '']) => (
            <SortableTh
              key={column}
              column={column}
              label={label}
              sort={sort}
              defaultSort="nombre"
              onSort={filter(setSort)}
            />
          ))}
          <Th>
            <span className="sr-only">Estado</span>
          </Th>
        </TableHead>
        <TableBody>
          {drivers.isPending && <LoadingRow colSpan={7} />}
          {drivers.data?.items.length === 0 && <EmptyRow colSpan={7}>No hay conductores que coincidan.</EmptyRow>}
          {drivers.data?.items.map((driver) => (
            <Tr key={driver.id}>
              <Td>
                <Link href={`/conductores/${driver.id}`} className="font-medium">
                  {driver.last_name}, {driver.first_name}
                </Link>
              </Td>
              <Td>{driver.cedula}</Td>
              <Td>{driver.phone}</Td>
              <Td>Tipo {driver.license_type}</Td>
              <Td>{formatDate(driver.license_expires_on)}</Td>
              <Td>{driver.base}</Td>
              <Td className="space-x-2 text-right">
                {!driver.active && <Badge>Inactivo</Badge>}
                <LicenseBadge driver={driver} />
              </Td>
            </Tr>
          ))}
        </TableBody>
      </Table>
      <Pagination data={drivers.data} onChange={setPage} />
    </div>
  )
}
