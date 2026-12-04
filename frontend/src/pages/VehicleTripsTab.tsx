import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { api } from '../api/client'
import type { Page, Trip } from '../api/types'
import { PAGE_SIZE, Pagination } from '../components/Pagination'
import { TripTable } from '../components/TripTable'
import { TRIP_SORTS, apiSort } from '../lib/sort'
import { ErrorMessage } from '../components/ui'
import { useVehicle } from './vehicleContext'

export function VehicleTripsTab() {
  const vehicle = useVehicle()
  const [page, setPage] = useState(1)
  const [sort, setSort] = useState('')
  const trips = useQuery({
    queryKey: ['trips', { vehicle: vehicle.id }, sort, page],
    queryFn: () =>
      api<Page<Trip>>('/trips', {
        params: { vehicle_id: vehicle.id, ...apiSort(sort, TRIP_SORTS), page, page_size: PAGE_SIZE },
      }),
    placeholderData: keepPreviousData,
  })

  return (
    <div>
      <ErrorMessage error={trips.error} />
      <TripTable
        trips={trips.data?.items}
        show="vehicle"
        sort={sort}
        onSort={(value) => {
          setSort(value)
          setPage(1)
        }}
      />
      <Pagination data={trips.data} onChange={setPage} />
    </div>
  )
}
