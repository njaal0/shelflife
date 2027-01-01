import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { confirmPasswordReset } from '../api/auth'
import { ApiError } from '../api/client'
import { useAuth } from '../auth/AuthContext'
import { Icon } from '../components/Icon'
import { PasswordField } from '../components/PasswordField'
import { newPasswordError } from '../lib/password'

/** Where the link in the reset email leads: /reset-password#token=... */
export function ResetPasswordPage() {
  const { pathname, search, hash } = useLocation()
  const navigate = useNavigate()
  const linkToken = new URLSearchParams(hash.slice(1)).get('token')
  const [token, setToken] = useState(linkToken)
  // Another link can be opened while this page is showing, which only changes the fragment.
  if (linkToken && linkToken !== token) setToken(linkToken)

  // The token is as good as a password, so keep it out of the address bar and the history.
  useEffect(() => {
    if (hash) navigate({ pathname, search }, { replace: true })
  }, [hash, pathname, search, navigate])

  return (
    <div className="auth-shell">
      <Link to="/" className="auth-brand">
        <span className="brand-mark">
          <Icon name="book" size={20} />
        </span>
        ShelfLife
      </Link>
      <div className="auth-card">{token ? <ResetForm key={token} token={token} /> : <InvalidLink missing />}</div>
    </div>
  )
}

function ResetForm({ token }: { token: string }) {
  const { logout } = useAuth()
  const navigate = useNavigate()
  const [password, setPassword] = useState('')
  const [passwordError, setPasswordError] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [invalidLink, setInvalidLink] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const passwordInput = useRef<HTMLInputElement>(null)

  function showPasswordError(message: string) {
    setPasswordError(message)
    passwordInput.current?.focus()
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setPasswordError(null)
    const invalid = newPasswordError(password)
    if (invalid) {
      showPasswordError(invalid)
      return
    }
    setSubmitting(true)
    try {
      await confirmPasswordReset({ token, newPassword: password })
      // Anyone signed in here has to log in again, as a reset revokes their refresh token.
      logout()
      navigate('/login', { replace: true, state: { passwordReset: true } })
    } catch (err) {
      const fields = err instanceof ApiError ? err.validationErrors : null
      if (err instanceof ApiError && (err.code === 'INVALID_RESET_TOKEN' || fields?.token)) setInvalidLink(true)
      else if (fields?.newPassword) showPasswordError(fields.newPassword)
      else setError(err instanceof ApiError ? err.message : 'Something went wrong. Try again.')
    } finally {
      setSubmitting(false)
    }
  }

  if (invalidLink) return <InvalidLink />

  return (
    <>
      <h1>Choose a new password</h1>
      <form onSubmit={handleSubmit} className="form" noValidate>
        <PasswordField
          ref={passwordInput}
          value={password}
          error={passwordError}
          onChange={(value) => {
            setPassword(value)
            setPasswordError(null)
          }}
          autoFocus
        />
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="btn btn-block" disabled={submitting}>
          {submitting ? 'Saving…' : 'Save new password'}
        </button>
      </form>
    </>
  )
}

/** `missing` when the address has no token, such as after reloading the page. */
function InvalidLink({ missing = false }: { missing?: boolean }) {
  // It can take the place of the form, along with the focused button.
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => heading.current?.focus(), [])

  return (
    <>
      <h1 ref={heading} tabIndex={-1}>
        {missing ? 'Open the link in your email' : 'This link doesn’t work'}
      </h1>
      <p role="alert">
        {missing
          ? 'To keep your reset link private, this page forgets it when you reload. Open it from the email again, or request a new one.'
          : 'It may have expired or been used already. Reset links work once, and only for a short time.'}
      </p>
      <Link to="/forgot-password" className="btn btn-block">
        Request a new link
      </Link>
    </>
  )
}
