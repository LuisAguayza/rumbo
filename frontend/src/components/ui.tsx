import {
  Banner,
  Checkbox as KumoCheckbox,
  Input as KumoInput,
  InputGroup,
  LayerCard,
  LinkButton as KumoLinkButton,
  Loader,
  Select as KumoSelect,
  Text,
  cn,
} from '@cloudflare/kumo'
import { MagnifyingGlassIcon, WarningCircleIcon } from '@phosphor-icons/react'
import type { ComponentProps, ReactNode } from 'react'
import type { Option } from '../lib/labels'

// Todas las pantallas sacan los controles de aquí, no de Kumo directamente: si hay que ajustar
// el sistema de diseño, se ajusta en un solo lugar.
export { Button, Link } from '@cloudflare/kumo'

/** Enlace con forma de botón (navega a otra pantalla). Por defecto, igual que un Button secundario. */
export function LinkButton({ variant = 'secondary', ...props }: ComponentProps<typeof KumoLinkButton>) {
  return <KumoLinkButton variant={variant} {...props} />
}

/** Campo de texto, número o fecha. Con `label` lleva su etiqueta; sin ella, usa `aria-label`. */
export function Input({ className, ...props }: ComponentProps<typeof KumoInput>) {
  return <KumoInput className={cn('w-full min-w-0', className)} {...props} />
}

/** Campo de búsqueda: con la lupa se distingue a primera vista de los filtros que lo acompañan. */
export function SearchInput({ className, ...props }: ComponentProps<typeof InputGroup.Input>) {
  return (
    <InputGroup className={cn('w-full', className)}>
      <InputGroup.Addon>
        <MagnifyingGlassIcon size={16} />
      </InputGroup.Addon>
      <InputGroup.Input type="search" {...props} />
    </InputGroup>
  )
}

export function Checkbox({
  label,
  checked,
  onChange,
}: {
  label: string
  checked: boolean
  onChange: (checked: boolean) => void
}) {
  return <KumoCheckbox label={label} checked={checked} onCheckedChange={(value) => onChange(value === true)} />
}

type SelectProps = {
  options: Option[]
  value: string
  onChange: (value: string) => void
  label?: string
  'aria-label'?: string
  required?: boolean
  disabled?: boolean
  className?: string
}

/** Lista desplegable. Una opción con value '' sirve para "Todos", "Elegir…" o "Sin asignar". */
export function Select({ options, value, onChange, className, ...props }: SelectProps) {
  // Base UI fija el input oculto (el que valida `required`) arriba a la izquierda de la ventana, y
  // el aviso del navegador ("Completa este campo") salía ahí. Lo anclamos debajo del campo.
  return (
    <div
      className={cn(
        'relative min-w-0 [&_input[aria-hidden=true]]:absolute! [&_input[aria-hidden=true]]:top-full! [&_input[aria-hidden=true]]:left-4!',
        // En una celda de grilla el campo no crece más que ella: el texto largo se corta.
        '[&_button]:w-full [&_button]:min-w-0 [&_button_span]:truncate',
        className,
      )}
    >
      <KumoSelect
        items={options}
        value={value}
        onValueChange={(next) => onChange((next as string | null) ?? '')}
        className="w-full"
        {...props}
      />
    </div>
  )
}

export function ErrorMessage({ error }: { error: unknown }) {
  if (!error) return null
  const message = error instanceof Error ? error.message : String(error)
  return <Banner variant="error" icon={<WarningCircleIcon weight="fill" />} title={message} />
}

/** Tarjeta. Con `title` lleva cabecera (y `actions` a la derecha); sin él, es una superficie simple. */
export function Card({
  title,
  actions,
  children,
  className,
}: {
  title?: ReactNode
  actions?: ReactNode
  children: ReactNode
  className?: string
}) {
  if (title === undefined) return <LayerCard className={cn('p-5', className)}>{children}</LayerCard>
  return (
    <LayerCard className={className}>
      <LayerCard.Secondary className="justify-between">
        <h2 className="text-kumo-strong">{title}</h2>
        {actions && <div className="flex gap-2">{actions}</div>}
      </LayerCard.Secondary>
      <LayerCard.Primary className="block flex-1 p-5">{children}</LayerCard.Primary>
    </LayerCard>
  )
}

export function Loading() {
  return (
    <div className="flex items-center gap-2 text-kumo-subtle">
      <Loader size="sm" />
      Cargando…
    </div>
  )
}

/** Texto secundario: descripciones, "Sin asignar", valores vacíos. */
export function Muted({ children }: { children: ReactNode }) {
  return <span className="text-kumo-subtle">{children}</span>
}

export function SectionTitle({ children }: { children: ReactNode }) {
  return (
    <Text variant="heading" as="h2">
      {children}
    </Text>
  )
}
