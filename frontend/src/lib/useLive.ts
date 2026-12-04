import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { api } from '../api/client'
import { invalidateFleet } from './queries'
import type { LiveEvent, LiveSnapshot, LiveTrip, Simulation } from '../api/types'

const KEY = ['live']
export const SIMULATION_KEY = ['live', 'simulation']
const MAX_EVENTS = 40

export type Connection = 'connecting' | 'live' | 'reconnecting'

const byEta = (a: LiveTrip, b: LiveTrip) => a.eta.localeCompare(b.eta)

/**
 * La foto de «En vivo» (GET /api/live) y, encima, lo que va llegando por el stream: cada mensaje
 * corrige la foto en la caché de React Query. Si la conexión se corta, EventSource reintenta
 * solo; al volver se pide la foto de nuevo, por si algo pasó mientras tanto.
 */
export function useLive() {
  const queryClient = useQueryClient()
  const snapshot = useQuery({ queryKey: KEY, queryFn: () => api<LiveSnapshot>('/live') })
  const [connection, setConnection] = useState<Connection>('connecting')
  const [lastMessageAt, setLastMessageAt] = useState<Date | null>(null)

  useEffect(() => {
    const source = new EventSource('/api/live/stream')
    let dropped = false
    const update = (change: (data: LiveSnapshot) => LiveSnapshot) => {
      queryClient.setQueryData<LiveSnapshot>(KEY, (data) => (data ? change(data) : data))
      setLastMessageAt(new Date())
    }

    source.onopen = () => {
      setConnection('live')
      if (dropped) queryClient.invalidateQueries({ queryKey: KEY })
      dropped = false
    }
    source.onerror = () => {
      dropped = true
      setConnection('reconnecting')
    }
    source.addEventListener('trip', (message) => {
      const trip: LiveTrip = JSON.parse(message.data)
      update((data) => ({
        ...data,
        trips: [...data.trips.filter((t) => t.id !== trip.id), trip].sort(byEta),
      }))
    })
    source.addEventListener('event', (message) => {
      const event: LiveEvent = JSON.parse(message.data)
      update((data) => ({
        ...data,
        events: [event, ...data.events.filter((e) => e.id !== event.id)].slice(0, MAX_EVENTS),
      }))
      // Un incidente del GPS cambia el estado de un vehículo, «Hoy» y la lista de incidentes.
      if (event.kind === 'incident' || event.kind === 'incident_cleared') invalidateFleet(queryClient)
    })
    // Alguien reportó un incidente o decidió qué se hace con él.
    source.addEventListener('incident', () => invalidateFleet(queryClient))
    // Alguien cambió la velocidad del simulador: los demás administradores lo ven al momento.
    source.addEventListener('simulation', (message) => {
      queryClient.setQueryData<Simulation>(SIMULATION_KEY, JSON.parse(message.data))
    })
    source.addEventListener('closed', (message) => {
      const { id } = JSON.parse(message.data) as { id: number }
      update((data) => ({ ...data, trips: data.trips.filter((t) => t.id !== id) }))
    })
    return () => source.close()
  }, [queryClient])

  return { ...snapshot, connection, lastMessageAt }
}

/** La hora actual, refrescada cada `ms`: para «hace 4 s» y «llegan en la próxima hora». */
export function useNow(ms = 5000): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), ms)
    return () => clearInterval(timer)
  }, [ms])
  return now
}
