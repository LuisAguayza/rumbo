import { Button, Dialog, InputArea, Radio, cn } from '@cloudflare/kumo'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { api } from '../api/client'
import type { Incident, IncidentKind, IncidentSeverity, IncidentSource } from '../api/types'
import { useAuth } from '../auth/context'
import { INCIDENT_KIND, MECHANICAL_KINDS, ROAD_KINDS, SEVERITY, STATE } from '../lib/fleet'
import { inputToIso, nowForInput } from '../lib/format'
import { invalidateFleet, useFleet } from '../lib/queries'
import { Icon } from '../rumbo/components'
import { ErrorMessage, Input, Select } from './ui'

const SEVERITIES: IncidentSeverity[] = ['can_continue', 'must_stop', 'out_of_service']

/**
 * Reportar un incidente. Se abre con el vehículo (y el lugar) ya puestos cuando se viene
 * de su ficha o de «En vivo». Al guardar, avisa con el incidente creado.
 */
export function ReportIncidentDialog({
  open,
  onOpenChange,
  vehicleId,
  place,
  onReported,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  vehicleId?: number
  place?: string
  onReported?: (incident: Incident) => void
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog size="lg" className="max-h-[calc(100dvh-2rem)] overflow-y-auto p-6 sm:w-[600px]">
        {/* Se monta al abrir: cada vez empieza con los valores de ese momento. */}
        {open && (
          <ReportForm
            vehicleId={vehicleId}
            place={place}
            onDone={(incident) => {
              onOpenChange(false)
              onReported?.(incident)
            }}
          />
        )}
      </Dialog>
    </Dialog.Root>
  )
}

function ReportForm({
  vehicleId,
  place: initialPlace,
  onDone,
}: {
  vehicleId?: number
  place?: string
  onDone: (incident: Incident) => void
}) {
  const { user } = useAuth()
  const queryClient = useQueryClient()
  const fleet = useFleet()
  const vehicles = (fleet.data?.vehicles ?? []).filter((v) => v.state !== 'retired')
  const [vehicle, setVehicle] = useState(vehicleId ? String(vehicleId) : '')
  const [kind, setKind] = useState<IncidentKind>('mechanical')
  const [severity, setSeverity] = useState<IncidentSeverity>('must_stop')
  const [place, setPlace] = useState(initialPlace ?? '')
  const [when, setWhen] = useState(nowForInput())
  const [reporter, setReporter] = useState('')
  const [detail, setDetail] = useState('')

  const chosen = vehicles.find((v) => String(v.id) === vehicle)
  // Quién lo reporta: el conductor del vehículo, quien está usando la app, o un mecánico.
  const reporters: { value: string; label: string; source: IncidentSource; name: string }[] = [
    ...(chosen?.driver
      ? [{ value: 'driver', label: `Conductor · ${chosen.driver.name}`, source: 'driver' as const, name: chosen.driver.name }]
      : [{ value: 'driver', label: 'Conductor', source: 'driver' as const, name: '' }]),
    user?.role === 'mechanic'
      ? { value: 'mechanic', label: `Mecánico · ${user.name}`, source: 'mechanic' as const, name: user.name }
      : { value: 'manager', label: `Jefe de flota · ${user?.name ?? ''}`, source: 'manager' as const, name: user?.name ?? '' },
    ...(user?.role === 'mechanic' ? [] : [{ value: 'mechanic', label: 'Mecánico', source: 'mechanic' as const, name: '' }]),
  ]
  const who = reporters.find((r) => r.value === reporter) ?? reporters[0]

  const save = useMutation({
    mutationFn: () =>
      api<Incident>('/incidents', {
        method: 'POST',
        body: {
          vehicle_id: Number(vehicle),
          incident_kind: kind,
          severity,
          place,
          detail,
          occurred_at: when ? inputToIso(when) : null,
          source: who?.source,
          reported_by: who?.name ?? '',
        },
      }),
    onSuccess: (incident) => {
      invalidateFleet(queryClient)
      queryClient.invalidateQueries({ queryKey: ['live'] })
      onDone(incident)
    },
  })

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    save.mutate()
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="flex items-start justify-between gap-4">
        <Dialog.Title className="text-xl font-semibold text-kumo-strong">Reportar incidente</Dialog.Title>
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
        value={vehicle}
        onChange={setVehicle}
        options={[
          { value: '', label: 'Elegir…' },
          ...vehicles.map((v) => ({
            value: String(v.id),
            label: `${v.plate} · ${v.make} ${v.model} · ${
              v.trip ? `en ruta ${v.trip.origin} → ${v.trip.destination}` : STATE[v.state].label.toLowerCase()
            }`,
          })),
        ]}
      />

      <Select
        label="Quién lo reporta"
        value={who?.value ?? ''}
        onChange={setReporter}
        options={reporters.map((r) => ({ value: r.value, label: r.label }))}
      />

      </div>

      <fieldset>
        <legend className="mb-2 text-sm font-medium text-kumo-default">Qué pasó</legend>
        <div className="flex flex-wrap gap-1.5">
          {[...MECHANICAL_KINDS, ...ROAD_KINDS].map((k) => (
            <KindChip key={k} kind={k} selected={kind === k} onSelect={() => setKind(k)} />
          ))}
        </div>
      </fieldset>

      <Radio.Group
        legend="Gravedad"
        orientation="horizontal"
        value={severity}
        onValueChange={(value) => setSeverity(value as IncidentSeverity)}
      >
        {SEVERITIES.map((s) => (
          <Radio.Item key={s} label={SEVERITY[s]} value={s} />
        ))}
      </Radio.Group>

      <div className="grid gap-4 sm:grid-cols-[1.4fr_1fr]">
        <Input
          label="Dónde"
          placeholder={chosen ? `Base ${chosen.base}` : ''}
          maxLength={60}
          value={place}
          onChange={(e) => setPlace(e.target.value)}
        />
        <Input label="Cuándo" type="datetime-local" required value={when} onChange={(e) => setWhen(e.target.value)} />
      </div>

      <InputArea
        label="Qué dice"
        required
        maxLength={200}
        rows={2}
        value={detail}
        onChange={(e) => setDetail(e.target.value)}
      />

      <div className="flex justify-end gap-2">
        <Dialog.Close render={(props) => <Button {...props}>Cancelar</Button>} />
        <Button type="submit" variant="primary" loading={save.isPending} disabled={!vehicle || !detail.trim()}>
          Reportar
        </Button>
      </div>
    </form>
  )
}

function KindChip({ kind, selected, onSelect }: { kind: IncidentKind; selected: boolean; onSelect: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onSelect}
      className={cn(
        'flex h-8 items-center gap-1.5 rounded-md px-2.5 text-sm whitespace-nowrap ring-1 ring-kumo-line',
        selected ? 'bg-kumo-info-tint text-kumo-strong ring-kumo-brand' : 'bg-kumo-base hover:bg-kumo-tint',
      )}
    >
      <Icon name={kind} size={16} />
      {INCIDENT_KIND[kind]}
    </button>
  )
}
