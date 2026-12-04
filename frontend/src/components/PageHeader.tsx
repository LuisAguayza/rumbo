import { Text } from '@cloudflare/kumo'
import type { ReactNode } from 'react'
import { Icon } from '../rumbo/components'
import type { IconName } from '../rumbo/icons'

/** El título de una página. Las secciones del menú llevan su ícono, el mismo del menú. */
export function PageTitle({ icon, children }: { icon?: IconName; children: ReactNode }) {
  return (
    <Text variant="heading" size="lg" as="h1">
      <span className="flex items-center gap-3 text-2xl whitespace-nowrap">
        {icon && <Icon name={icon} size={26} className="text-kumo-subtle" decorative />}
        {children}
      </span>
    </Text>
  )
}

export function PageHeader({ title, icon, actions }: { title: ReactNode; icon?: IconName; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
      <PageTitle icon={icon}>{title}</PageTitle>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  )
}
