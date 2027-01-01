import { useId, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { requestPasswordReset } from '../api/auth'
import { ApiError } from '../api/client'
import { Icon } from '../components/Icon'

function describeError(err: unknown): string {
  if (!(err instanceof ApiError)) return 'Something went wrong. Try again.'
  if (err.code === 'PASSWORD_RESET_UNAVAILABLE') {
    return 'Passwords can’t be reset here right now, because this server isn’t set up to send email. No link was sent.'
  }
  return err.validationErrors?.email ?? err.message
}

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [sent, setSent] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const id = useId()

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setSent(false)
    setSubmitting(true)
    try {
      await requestPasswordReset(email)
      setSent(true)
    } catch (err) {
      setError(describeError(err))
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
        <h1>Reset your password</h1>
        <p className="muted">Enter your email address and we’ll send you a link to choose a new password.</p>
        <form onSubmit={handleSubmit} className="form">
          <label>
            Email
            <input
              type="email"
              autoComplete="email"
              aria-describedby={error ? `${id}-error` : undefined}
              value={email}
              onChange={(e) => {
                setEmail(e.target.value)
                setError(null)
                setSent(false)
              }}
              required
              autoFocus
            />
          </label>
          {error && (
            <p className="error" id={`${id}-error`} role="alert">
              {error}
            </p>
          )}
          {sent && (
            <p className="success" role="status">
              If there is an account for that address, we’ve sent a link. The email says how long it works.
            </p>
          )}
          <button type="submit" className="btn btn-block" disabled={submitting}>
            {submitting ? 'Sending…' : 'Send link'}
          </button>
        </form>
        <p className="auth-footer">
          Remembered it? <Link to="/login">Log in</Link>
        </p>
      </div>
    </div>
  )
}
