import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { api } from '../api/client'
import type { Page, WorkOrder } from '../api/types'
import { useCanManageFleet } from '../auth/context'
import { PAGE_SIZE, Pagination } from '../components/Pagination'
import { WorkOrderTable } from '../components/WorkOrderTable'
import { WORK_ORDER_SORTS, apiSort } from '../lib/sort'
import { ErrorMessage, LinkButton } from '../components/ui'
import { useVehicle } from './vehicleContext'

export function VehicleWorkOrdersTab() {
  const vehicle = useVehicle()
  const canManage = useCanManageFleet()
  const [page, setPage] = useState(1)
  const [sort, setSort] = useState('')
  const orders = useQuery({
    queryKey: ['work-orders', 'list', { vehicle: vehicle.id }, sort, page],
    queryFn: () =>
      api<Page<WorkOrder>>('/work-orders', {
        params: { vehicle_id: vehicle.id, ...apiSort(sort, WORK_ORDER_SORTS), page, page_size: PAGE_SIZE },
      }),
    placeholderData: keepPreviousData,
  })

  return (
    <div className="space-y-4">
      {canManage && vehicle.status !== 'retired' && (
        <div className="flex justify-end">
          <LinkButton href={`/ordenes/nueva?vehiculo=${vehicle.id}`} variant="primary">
            Nueva orden
          </LinkButton>
        </div>
      )}
      <ErrorMessage error={orders.error} />
      <div>
        <WorkOrderTable
          orders={orders.data?.items}
          showPlate={false}
          sort={sort}
          onSort={(value) => {
            setSort(value)
            setPage(1)
          }}
        />
        <Pagination data={orders.data} onChange={setPage} />
      </div>
    </div>
  )
}
