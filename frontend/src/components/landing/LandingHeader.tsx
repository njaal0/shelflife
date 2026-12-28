import { useState } from 'react'
import { Link } from 'react-router-dom'
import { getTheme, setTheme } from '../../lib/theme'
import { Icon } from '../Icon'

export function LandingHeader() {
  const [theme, setThemeState] = useState(getTheme)
  const next = theme === 'dark' ? 'light' : 'dark'

  function toggleTheme() {
    setTheme(next)
    setThemeState(next)
  }

  return (
    <header className="landing-header">
      <div className="landing-wrap landing-header-inner">
        <Link to="/" className="brand landing-brand">
          <span className="brand-mark">
            <Icon name="book" size={16} />
          </span>
          ShelfLife
        </Link>
        <nav className="landing-header-actions" aria-label="Account">
          <button type="button" className="icon-button" aria-label={`Switch to ${next} mode`} onClick={toggleTheme}>
            <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={18} />
          </button>
          <Link to="/login" className="btn btn-ghost">
            Log in
          </Link>
          <Link to="/register" className="btn">
            <span className="landing-wide-only">Create your library</span>
            <span className="landing-narrow-only">Sign up</span>
          </Link>
        </nav>
      </div>
    </header>
  )
}
