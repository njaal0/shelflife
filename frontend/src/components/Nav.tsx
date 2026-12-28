import { NavLink } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { AccountMenu } from './AccountMenu'
import { Icon } from './Icon'
import { NavSearch } from './NavSearch'
import './nav.css'

const LINKS = [
  { to: '/shelves', label: 'Library', icon: 'shelf' as const },
  { to: '/calendar', label: 'Calendar', icon: 'calendar' as const },
]

export function Nav() {
  const { user } = useAuth()

  if (!user) return null

  return (
    <header className="nav">
      <div className="brand">
        <span className="brand-mark">
          <Icon name="book" size={16} />
        </span>
        <span className="brand-name">ShelfLife</span>
      </div>
      <nav className="nav-links" aria-label="Main">
        {LINKS.map((link) => (
          <NavLink key={link.to} to={link.to} className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}>
            <Icon name={link.icon} size={16} />
            <span>{link.label}</span>
          </NavLink>
        ))}
      </nav>
      <NavSearch />
      <AccountMenu user={user} />
    </header>
  )
}
