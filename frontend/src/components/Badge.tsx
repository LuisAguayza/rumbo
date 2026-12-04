import { Badge as KumoBadge } from '@cloudflare/kumo'
import type { ReactNode } from 'react'

// Estado al estilo de Kumo: texto neutro con contorno fino y un punto de color. El color dice
// el significado (bien, atención, problema); lo normal y lo que no requiere acción va en gris.
const variants = {
  success: 'success',
  warning: 'warning',
  danger: 'error',
  info: 'info',
  neutral: 'neutral',
} as const

export type Tone = keyof typeof variants

export function Badge({ tone = 'neutral', children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  // Kumo no trae punto azul: para «info» se dibuja aquí, del mismo tamaño que los suyos.
  if (tone === 'info')
    return (
      <KumoBadge variant="secondary" appearance="dot" className={className}>
        <span className="size-1.75 shrink-0 rounded-full bg-kumo-brand" aria-hidden />
        {children}
      </KumoBadge>
    )
  return (
    <KumoBadge variant={variants[tone]} appearance="dot" className={className}>
      {children}
    </KumoBadge>
  )
}
