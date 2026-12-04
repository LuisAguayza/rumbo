// Las consultas que comparten varias pantallas. Las claves empiezan por el recurso: al
// invalidar ['fleet'] o ['dashboard'], se refresca todo lo que cuelga de ellas.
import { useQuery, type QueryClient } from '@tanstack/react-query'
import { api } from '../api/client'
import type { FleetVehicle, NavCounts, VehicleOverview } from '../api/types'

export const FLEET_KEY = ['fleet'] as const
// Bajo ['dashboard']: lo que cambia «Hoy» cambia también el menú.
export const NAV_COUNTS_KEY = ['dashboard', 'counts'] as const

export function useFleet() {
  return useQuery({ queryKey: FLEET_KEY, queryFn: () => api<{ vehicles: FleetVehicle[] }>('/fleet') })
}

export function useVehicleOverview(vehicleId: number | null) {
  return useQuery({
    queryKey: [...FLEET_KEY, vehicleId],
    queryFn: () => api<VehicleOverview>(`/fleet/${vehicleId}`),
    enabled: vehicleId !== null,
  })
}

/** Los números del menú: se refrescan solos cada minuto. */
export function useNavCounts() {
  return useQuery({
    queryKey: NAV_COUNTS_KEY,
    queryFn: () => api<NavCounts>('/dashboard/counts'),
    refetchInterval: 60_000,
  }).data
}

/** Después de cambiar un vehículo, una orden o un incidente: la flota, «Hoy», el menú y los incidentes. */
export function invalidateFleet(queryClient: QueryClient): void {
  for (const key of [FLEET_KEY, ['dashboard'], ['incidents']]) queryClient.invalidateQueries({ queryKey: key })
}
