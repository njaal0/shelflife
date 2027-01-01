import { useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { ApiError } from '../api/client'
import { Icon } from '../components/Icon'

export function LoginPage() {
  const { login } = useAuth()
  const navigate = useNavigate()
  const passwordReset = useLocation().state?.passwordReset === true
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setSubmitting(true)
    try {
      await login(email, password)
      navigate('/shelves')
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Try again.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="auth-shell">
      <Link to="/" className="auth-brand">
        <span className="brand-mark">
          <Icon name="book" size={20} />
        </span>
        ShelfLife
      </Link>
      <div className="auth-card">
        <h1>Welcome back</h1>
        {passwordReset && !error && (
          <p className="success" role="status">
            Your password has been changed. Log in with the new one.
          </p>
        )}
        <form onSubmit={handleSubmit} className="form">
          <label>
            Email
            <input
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              autoFocus
            />
          </label>
          <label>
            Password
            <input
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </label>
          <Link to="/forgot-password" className="auth-forgot">
            Forgot your password?
          </Link>
          {error && <p className="error">{error}</p>}
          <button type="submit" className="btn btn-block" disabled={submitting}>
            {submitting ? 'Logging in…' : 'Log in'}
          </button>
        </form>
        <p className="auth-footer">
          No account yet? <Link to="/register">Register</Link>
        </p>
      </div>
    </div>
  )
}
