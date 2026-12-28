import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import type { UserResponse } from '../api/types'
import { useAuth } from '../auth/AuthContext'
import { getTheme, setTheme } from '../lib/theme'
import { Icon } from './Icon'

export function AccountMenu({ user }: { user: UserResponse }) {
  const { logout } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [theme, setThemeState] = useState(getTheme)
  // Holds the location the menu was opened on, so any navigation closes it.
  const [openedAt, setOpenedAt] = useState<string | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)

  // Forget it on navigation, or going Back to that location would open the menu again.
  if (openedAt !== null && openedAt !== location.key) setOpenedAt(null)

  const open = openedAt === location.key
  const name = user.displayName?.trim() || user.email || 'Your account'

  useEffect(() => {
    if (!open) return
    function handlePointerDown(e: PointerEvent) {
      if (!rootRef.current?.contains(e.target as Node)) setOpenedAt(null)
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key !== 'Escape') return
      setOpenedAt(null)
      buttonRef.current?.focus()
    }
    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [open])

  function toggleTheme() {
    const next = theme === 'dark' ? 'light' : 'dark'
    setTheme(next)
    setThemeState(next)
  }

  function handleLogout() {
    logout()
    navigate('/login')
  }

  return (
    <div
      className="account"
      ref={rootRef}
      onBlur={(e) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOpenedAt(null)
      }}
    >
      <button
        type="button"
        ref={buttonRef}
        className="account-button"
        aria-label="Account"
        aria-expanded={open}
        aria-controls={open ? 'account-panel' : undefined}
        onClick={() => setOpenedAt(open ? null : location.key)}
      >
        {name.charAt(0).toUpperCase()}
      </button>

      {open && (
        <div className="account-panel" id="account-panel">
          <div className="account-identity">
            <p className="account-name">{name}</p>
            {user.email && user.email !== name && <p className="account-email">{user.email}</p>}
          </div>
          <Link to="/profile" className="account-item">
            <Icon name="user" size={16} />
            Profile
          </Link>
          <Link to="/reading-test" className="account-item">
            <Icon name="clock" size={16} />
            Reading speed test
          </Link>
          <button type="button" className="account-item" onClick={toggleTheme}>
            <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={16} />
            {theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          </button>
          <button type="button" className="account-item account-item-logout" onClick={handleLogout}>
            <Icon name="logout" size={16} />
            Log out
          </button>
        </div>
      )}
    </div>
  )
}
