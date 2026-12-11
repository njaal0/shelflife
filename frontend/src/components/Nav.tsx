import { useState } from 'react'
import { NavLink, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { Icon } from './Icon'
import { getTheme, setTheme } from '../lib/theme'

const LINKS = [
  { to: '/shelves', label: 'Shelves', icon: 'shelf' as const },
  { to: '/search', label: 'Add a book', icon: 'search' as const },
  { to: '/reading-test', label: 'Reading test', icon: 'clock' as const },
  { to: '/calendar', label: 'Calendar', icon: 'calendar' as const },
  { to: '/profile', label: 'Profile', icon: 'user' as const },
]

export function Nav() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const [theme, setThemeState] = useState(getTheme)

  if (!user) return null

  function handleLogout() {
    logout()
    navigate('/login')
  }

  function toggleTheme() {
    const next = theme === 'dark' ? 'light' : 'dark'
    setTheme(next)
    setThemeState(next)
  }

  return (
    <nav className="nav">
      <div className="brand">
        <span className="brand-mark">
          <Icon name="book" size={16} />
        </span>
        ShelfLife
      </div>
      <div className="nav-right">
        <div className="nav-links">
          {LINKS.map((link) => (
            <NavLink
              key={link.to}
              to={link.to}
              className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}
            >
              <Icon name={link.icon} size={16} />
              <span>{link.label}</span>
            </NavLink>
          ))}
        </div>
        <button
          className="icon-button"
          onClick={toggleTheme}
          aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
        >
          <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={18} />
        </button>
        <button className="icon-button" onClick={handleLogout} aria-label="Log out" title="Log out">
          <Icon name="logout" size={18} />
        </button>
      </div>
    </nav>
  )
}
