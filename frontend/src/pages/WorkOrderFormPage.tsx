import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { InputArea } from '@cloudflare/kumo'
import { useState, type FormEvent } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { api } from '../api/client'
import type { MaintenancePlan, Mechanic, Page, Priority, Vehicle, WorkOrder } from '../api/types'
import { useBreadcrumbs } from '../components/useBreadcrumbs'
import { FormPage } from '../components/FormPage'
import { Button, ErrorMessage, Select } from '../components/ui'
import { priorityLabels, toOptions } from '../lib/labels'

export function WorkOrderFormPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [searchParams] = useSearchParams()
  const [vehicleId, setVehicleId] = useState(searchParams.get('vehiculo') ?? '')
  // Desde «Hoy» se llega con el plan atrasado ya elegido (?plan=).
  const [planId, setPlanId] = useState(searchParams.get('plan') ?? '')
  const [description, setDescription] = useState('')
  const [priority, setPriority] = useState<Priority>('medium')
  const [assigneeId, setAssigneeId] = useState('')
  useBreadcrumbs([{ label: 'Nueva orden' }])

  const vehicles = useQuery({
    queryKey: ['vehicles', 'list', 'all'],
    queryFn: () => api<Page<Vehicle>>('/vehicles', { params: { page_size: 100 } }),
  })
  const plans = useQuery({
    queryKey: ['maintenance', 'plans', Number(vehicleId)],
    queryFn: () => api<MaintenancePlan[]>(`/maintenance/vehicles/${vehicleId}/plans`),
    enabled: vehicleId !== '',
  })
  const mechanics = useQuery({
    queryKey: ['work-orders', 'mechanics'],
    queryFn: () => api<Mechanic[]>('/work-orders/mechanics'),
  })

  const save = useMutation({
    mutationFn: () =>
      api<WorkOrder>('/work-orders', {
        method: 'POST',
        body: {
          vehicle_id: Number(vehicleId),
          plan_id: planId ? Number(planId) : null,
          description,
          priority,
          assignee_id: assigneeId ? Number(assigneeId) : null,
        },
      }),
    onSuccess: (order) => {
      queryClient.invalidateQueries({ queryKey: ['work-orders'] })
      navigate(`/ordenes/${order.id}`)
    },
  })

  // Si se llegó desde la ficha de un vehículo, se vuelve a ella.
  const fromVehicle = searchParams.get('vehiculo')
  const fromPlate = vehicles.data?.items.find((v) => String(v.id) === fromVehicle)?.plate
  const back = fromVehicle
    ? { href: `/vehiculos/${fromVehicle}/ordenes`, label: fromPlate ?? 'Vehículo' }
    : { href: '/ordenes', label: 'Órdenes de trabajo' }

  function choosePlan(id: string) {
    setPlanId(id)
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    save.mutate()
  }

  return (
    <FormPage back={back} title="Nueva orden de trabajo">
      <form onSubmit={handleSubmit} className="space-y-4">
        <ErrorMessage error={save.error} />
        <div className="grid grid-cols-2 gap-4">
          <Select
            label="Vehículo"
            required
            value={vehicleId}
            onChange={(value) => {
              setVehicleId(value)
              setPlanId('')
            }}
            options={[
              { value: '', label: 'Elegir…' },
              ...(vehicles.data?.items.map((v) => ({
                value: String(v.id),
                label: `${v.plate} · ${v.make} ${v.model}`,
              })) ?? []),
            ]}
          />
          <Select
            label="Plan de mantenimiento"
            required={false}
            value={planId}
            disabled={!vehicleId}
            onChange={choosePlan}
            options={[
              { value: '', label: 'Ninguno: reparación' },
              ...(plans.data?.map((plan) => ({ value: String(plan.id), label: plan.kind_label })) ?? []),
            ]}
          />
        </div>
        <InputArea
          label="Descripción"
          required
          rows={4}
          maxLength={500}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
        <div className="grid grid-cols-2 gap-4">
          <Select
            label="Prioridad"
            value={priority}
            onChange={(value) => setPriority(value as Priority)}
            options={toOptions(priorityLabels)}
          />
          <Select
            label="Mecánico"
            value={assigneeId}
            onChange={setAssigneeId}
            options={[
              { value: '', label: 'Sin asignar' },
              ...(mechanics.data?.map((m) => ({ value: String(m.id), label: m.name })) ?? []),
            ]}
          />
        </div>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={() => navigate(-1)}>
            Cancelar
          </Button>
          <Button type="submit" variant="primary" loading={save.isPending}>
            Abrir orden
          </Button>
        </div>
      </form>
    </FormPage>
  )
}
