import type { ReactNode } from 'react'
import { Icon, type IconName } from './Icon'

interface EmptyStateProps {
  icon?: IconName
  title: string
  description?: string
  action?: ReactNode
}

export function EmptyState({ icon = 'book', title, description, action }: EmptyStateProps) {
  return (
    <div className="empty-state">
      <div className="empty-state-icon">
        <Icon name={icon} size={28} />
      </div>
      <p className="empty-state-title">{title}</p>
      {description && <p className="muted">{description}</p>}
      {action}
    </div>
  )
}

export function Spinner() {
  return <span className="spinner" aria-label="Loading" />
}
