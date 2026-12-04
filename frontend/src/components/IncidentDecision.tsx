import { Button, InputArea, Radio } from '@cloudflare/kumo'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { api } from '../api/client'
import type { Incident, IncidentDetail, Mechanic } from '../api/types'
import { invalidateFleet } from '../lib/queries'
import { Icon } from '../rumbo/components'
import { ErrorMessage, Input, Select } from './ui'

type Choice = 'create' | 'join' | 'close'

/**
 * Qué se hace con un incidente pendiente: abrir una orden (con la descripción ya
 * escrita), sumarlo a una orden abierta del vehículo o cerrarlo con una nota. Solo el
 * jefe de flota decide; quien no puede, no ve el formulario.
 */
export function IncidentDecision({
  incident,
  onDecided,
}: {
  incident: IncidentDetail
  onDecided?: (incident: Incident) => void
}) {
  const queryClient = useQueryClient()
  const hasOrders = incident.open_orders.length > 0
  const [choice, setChoice] = useState<Choice>('create')
  // La orden lleva lo que dijo quien lo reportó.
  const [description, setDescription] = useState(incident.detail.slice(0, 500))
  const [planId, setPlanId] = useState('')
  const [assigneeId, setAssigneeId] = useState('')
  const [orderId, setOrderId] = useState(hasOrders ? String(incident.open_orders[0]?.id) : '')
  const [resolution, setResolution] = useState('')
  const urgent = incident.severity !== 'can_continue'

  const mechanics = useQuery({
    queryKey: ['work-orders', 'mechanics'],
    queryFn: () => api<Mechanic[]>('/work-orders/mechanics'),
  })

  const decide = useMutation({
    mutationFn: () =>
      api<Incident>(`/incidents/${incident.id}/decision`, {
        method: 'POST',
        body:
          choice === 'create'
            ? {
                action: 'create_order',
                description,
                plan_id: planId ? Number(planId) : null,
                assignee_id: assigneeId ? Number(assigneeId) : null,
              }
            : choice === 'join'
              ? { action: 'join_order', work_order_id: Number(orderId) }
              : { action: 'close', resolution },
      }),
    onSuccess: (decided) => {
      invalidateFleet(queryClient)
      queryClient.invalidateQueries({ queryKey: ['work-orders'] })
      queryClient.invalidateQueries({ queryKey: ['live'] })
      onDecided?.(decided)
    },
  })

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    decide.mutate()
  }

  const joined = incident.open_orders.find((o) => String(o.id) === orderId)
  const submitLabel =
    choice === 'create' ? 'Crear orden de trabajo' : choice === 'join' ? `Unir a ${joined?.code ?? 'la orden'}` : 'Cerrar sin orden'

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <ErrorMessage error={decide.error} />
      <Radio.Group legend="¿Qué hacemos?" value={choice} onValueChange={(value) => setChoice(value as Choice)}>
        <Radio.Item value="create" label={`Crear una orden de trabajo${urgent ? ', prioridad alta' : ''}`} />
        <Radio.Item
          value="join"
          label={hasOrders ? 'Unir a una orden abierta' : 'Unir a una orden abierta (no tiene)'}
          disabled={!hasOrders}
        />
        <Radio.Item value="close" label="Cerrar sin orden" />
      </Radio.Group>

      {choice === 'create' && (
        <div className="space-y-3">
          <Input label="Descripción" required maxLength={500} value={description} onChange={(e) => setDescription(e.target.value)} />
          <div className="grid gap-3 sm:grid-cols-2">
            <Select
              label="Plan de mantenimiento"
              value={planId}
              onChange={setPlanId}
              options={[
                { value: '', label: 'Ninguno: reparación' },
                ...incident.services.map((s) => ({ value: String(s.plan_id), label: s.kind_label })),
              ]}
            />
            <Select
              label="Mecánico"
              value={assigneeId}
              onChange={setAssigneeId}
              options={[
                { value: '', label: 'Sin asignar' },
                ...(mechanics.data ?? []).map((m) => ({ value: String(m.id), label: m.name })),
              ]}
            />
          </div>
        </div>
      )}
      {choice === 'join' && hasOrders && (
        <Select
          label="Orden"
          value={orderId}
          onChange={setOrderId}
          options={incident.open_orders.map((o) => ({ value: String(o.id), label: `${o.code} · ${o.description}` }))}
        />
      )}
      {choice === 'close' && (
        <InputArea
          label="Nota"
          required
          maxLength={200}
          rows={2}
          value={resolution}
          onChange={(e) => setResolution(e.target.value)}
        />
      )}

      <div className="flex flex-wrap gap-2">
        <Button
          type="submit"
          variant="primary"
          loading={decide.isPending}
          icon={<Icon name={choice === 'close' ? 'al-dia' : 'orden-de-trabajo'} />}
          disabled={(choice === 'create' && !description.trim()) || (choice === 'close' && !resolution.trim())}
        >
          {submitLabel}
        </Button>
        {incident.driver?.phone && (
          <a
            href={`tel:${incident.driver.phone.replace(/\s/g, '')}`}
            className="inline-flex h-9 items-center gap-2 rounded-md px-3 text-sm text-kumo-default ring-1 ring-kumo-line hover:bg-kumo-tint"
          >
            <Icon name="llamar" />
            Llamar a {incident.driver.name.split(' ')[0]}
          </a>
        )}
      </div>
    </form>
  )
}
