import { NavLink, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'

export function Nav() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()

  if (!user) return null

  function handleLogout() {
    logout()
    navigate('/login')
  }

  return (
    <nav className="nav">
      <div className="nav-links">
        <NavLink to="/shelves">Shelves</NavLink>
        <NavLink to="/search">Add a book</NavLink>
        <NavLink to="/reading-test">Reading test</NavLink>
        <NavLink to="/profile">Profile</NavLink>
      </div>
      <button className="link-button" onClick={handleLogout}>
        Log out
      </button>
    </nav>
  )
}
