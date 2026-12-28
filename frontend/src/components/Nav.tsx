import { NavLink } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { useReadingTest } from '../reading/ReadingTestContext'
import { AccountMenu } from './AccountMenu'
import { Icon } from './Icon'
import { NavSearch } from './NavSearch'
import './nav.css'

const LINKS = [
  { to: '/shelves', label: 'Library' },
  { to: '/calendar', label: 'Calendar' },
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
            {link.label}
          </NavLink>
        ))}
      </nav>
      <NavSearch />
      <ReadingSpeedButton />
      <AccountMenu user={user} />
    </header>
  )
}

/** Always in view: an invitation until a reading test is completed, the reading speed after that. */
function ReadingSpeedButton() {
  const { latestTest, activeTest, loading, error } = useReadingTest()

  // An empty box, rather than a guess that turns out to be wrong.
  if (loading) return <span className="nav-speed" aria-hidden="true" />

  if (latestTest || (error && !activeTest)) {
    return (
      <NavLink to="/reading-test" className="nav-speed">
        <Icon name="clock" size={16} />
        {latestTest ? (
          <span>
            {Math.round(latestTest.wordsPerMinute ?? 0)} wpm
            <span className="nav-visually-hidden">, your reading speed</span>
          </span>
        ) : (
          'Reading test'
        )}
      </NavLink>
    )
  }

  return (
    <NavLink to="/reading-test" className="nav-speed nav-speed-cta">
      <Icon name="clock" size={16} />
      <span className="nav-speed-long">{activeTest ? 'Finish your reading test' : 'Test your reading speed'}</span>
      <span className="nav-speed-short">{activeTest ? 'Finish test' : 'Reading test'}</span>
    </NavLink>
  )
}
