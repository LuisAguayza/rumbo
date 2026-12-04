import { Button, Dialog } from '@cloudflare/kumo'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { api } from '../api/client'
import type { FleetVehicle, Trip } from '../api/types'
import { inputToIso, nowForInput } from '../lib/format'
import { invalidateFleet, useFleet } from '../lib/queries'
import { Icon } from '../rumbo/components'
import { ErrorMessage, Input, Select } from './ui'

/**
 * Registrar la salida de un viaje a mano. El conductor es el asignado al vehículo (no
 * se elige), el origen arranca en su sede y los km de salida en su odómetro.
 */
export function RegisterTripDialog({
  open,
  onOpenChange,
  onRegistered,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onRegistered?: (trip: Trip) => void
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog size="lg" className="max-h-[calc(100dvh-2rem)] overflow-y-auto p-6 sm:w-[600px]">
        {open && (
          <RegisterForm
            onDone={(trip) => {
              onOpenChange(false)
              onRegistered?.(trip)
            }}
          />
        )}
      </Dialog>
    </Dialog.Root>
  )
}

function RegisterForm({ onDone }: { onDone: (trip: Trip) => void }) {
  const queryClient = useQueryClient()
  const fleet = useFleet()
  // Salen los activos que no están ya de viaje.
  const vehicles = (fleet.data?.vehicles ?? [])
    .filter((v) => v.status === 'active' && !v.trip)
    .sort((a, b) => a.plate.localeCompare(b.plate))
  const cities = useQuery({ queryKey: ['trips', 'cities'], queryFn: () => api<string[]>('/trips/cities') })
  const cityOptions = cities.data?.map((city) => ({ value: city, label: city })) ?? []

  const [vehicleId, setVehicleId] = useState('')
  const [origin, setOrigin] = useState('Cuenca')
  const [destination, setDestination] = useState('Guayaquil')
  const [departedAt, setDepartedAt] = useState(nowForInput())
  const [startKm, setStartKm] = useState('')
  const [client, setClient] = useState('')
  const [cargo, setCargo] = useState('')
  const [weight, setWeight] = useState('')

  const vehicle: FleetVehicle | undefined = vehicles.find((v) => String(v.id) === vehicleId)
  const driver = vehicle?.driver

  function chooseVehicle(id: string) {
    setVehicleId(id)
    const chosen = vehicles.find((v) => String(v.id) === id)
    if (!chosen) return
    setOrigin(chosen.base)
    if (destination === chosen.base) setDestination(chosen.base === 'Cuenca' ? 'Guayaquil' : 'Cuenca')
    setStartKm(String(chosen.odometer_km))
  }

  const save = useMutation({
    mutationFn: () =>
      api<Trip>('/trips', {
        method: 'POST',
        body: {
          vehicle_id: Number(vehicleId),
          driver_id: driver?.id,
          origin,
          destination,
          departed_at: inputToIso(departedAt),
          start_km: startKm === '' ? null : Number(startKm),
          client: client.trim(),
          cargo: cargo.trim(),
          weight_kg: weight === '' ? 0 : Number(weight),
        },
      }),
    onSuccess: (trip) => {
      queryClient.invalidateQueries({ queryKey: ['trips'] })
      queryClient.invalidateQueries({ queryKey: ['live'] })
      invalidateFleet(queryClient)
      onDone(trip)
    },
  })

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    save.mutate()
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="flex items-start justify-between gap-4">
        <Dialog.Title className="text-xl font-semibold text-kumo-strong">Registrar salida</Dialog.Title>
        <Dialog.Close
          render={(props) => (
            <Button {...props} variant="ghost" size="sm" shape="square" aria-label="Cerrar">
              <Icon name="cerrar" size={18} />
            </Button>
          )}
        />
      </div>
      <ErrorMessage error={save.error} />

      <div className="grid gap-4 sm:grid-cols-[1.4fr_1fr]">
        <Select
          label="Vehículo"
          required
          value={vehicleId}
          onChange={chooseVehicle}
          options={[
            { value: '', label: 'Elegir…' },
            ...vehicles.map((v) => ({ value: String(v.id), label: `${v.plate} · ${v.model}` })),
          ]}
        />
        <Input label="Conductor" disabled value={vehicleId ? (driver?.name ?? 'Sin conductor asignado') : ''} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Select label="Origen" value={origin} onChange={setOrigin} options={cityOptions} />
        <Select label="Destino" value={destination} onChange={setDestination} options={cityOptions} />
        <Input
          label="Salida"
          type="datetime-local"
          required
          value={departedAt}
          onChange={(e) => setDepartedAt(e.target.value)}
        />
        <Input label="Km de salida" type="number" min={0} value={startKm} onChange={(e) => setStartKm(e.target.value)} />
      </div>
      <Input label="Cliente" maxLength={120} value={client} onChange={(e) => setClient(e.target.value)} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Input label="Carga" maxLength={120} value={cargo} onChange={(e) => setCargo(e.target.value)} />
        <Input label="Peso (kg)" type="number" min={0} value={weight} onChange={(e) => setWeight(e.target.value)} />
      </div>

      <div className="flex justify-end gap-2">
        <Dialog.Close render={(props) => <Button {...props}>Cancelar</Button>} />
        <Button type="submit" variant="primary" loading={save.isPending} disabled={!vehicleId || !driver}>
          Registrar salida
        </Button>
      </div>
    </form>
  )
}
