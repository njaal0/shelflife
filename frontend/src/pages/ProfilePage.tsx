import { useId, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import * as usersApi from '../api/users'
import { ApiError } from '../api/client'
import { useBooks } from '../books/BooksContext'
import { PasswordField } from '../components/PasswordField'
import { newPasswordError } from '../lib/password'

type Field = 'email' | 'displayName' | 'currentPassword'

export function ProfilePage() {
  const { user, logout, updateProfile } = useAuth()
  const { books, loading: booksLoading, error: booksError } = useBooks()
  const navigate = useNavigate()
  const [email, setEmail] = useState(user?.email ?? '')
  const [displayName, setDisplayName] = useState(user?.displayName ?? '')
  const [currentPassword, setCurrentPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<Field, string>>>({})
  const [message, setMessage] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const emailInput = useRef<HTMLInputElement>(null)
  const passwordInput = useRef<HTMLInputElement>(null)
  const id = useId()

  if (!user) return null

  const savedEmail = user.email ?? ''
  const emailChanged = email.trim() !== '' && email.trim() !== savedEmail
  const savedBooks = booksLoading || booksError ? user.totalBooks : books.length

  async function handleSave(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setMessage(null)
    setFieldErrors({})
    const trimmedEmail = email.trim()
    if (!trimmedEmail) {
      setFieldErrors({ email: 'Enter your email address. You need it to log in.' })
      emailInput.current?.focus()
      return
    }
    if (emailChanged && !currentPassword) {
      setFieldErrors({ currentPassword: 'Enter your current password to change your email address.' })
      passwordInput.current?.focus()
      return
    }
    setSaving(true)
    try {
      const saved = await updateProfile(
        emailChanged ? { email: trimmedEmail, currentPassword, displayName } : { displayName },
      )
      // The backend stores the address in lowercase. Anything typed since the save began is newer, so it stays.
      setEmail((current) => (current === email ? (saved.email ?? '') : current))
      setCurrentPassword('')
      setMessage('Profile updated.')
    } catch (err) {
      const {
        email: emailError,
        displayName: displayNameError,
        currentPassword: passwordError,
      } = (err instanceof ApiError && err.validationErrors) || ({} as Record<string, string | undefined>)
      if (emailError || displayNameError || passwordError) {
        setFieldErrors({ email: emailError, displayName: displayNameError, currentPassword: passwordError })
      } else if (err instanceof ApiError && err.code === 'INVALID_CURRENT_PASSWORD') {
        setFieldErrors({ currentPassword: err.message })
        passwordInput.current?.focus()
      } else setError(err instanceof ApiError ? err.message : 'Could not update your profile.')
    } finally {
      setSaving(false)
    }
  }

  function clearFieldError(field: Field) {
    setFieldErrors((prev) => ({ ...prev, [field]: undefined }))
  }

  const errorFor = (field: Field) =>
    fieldErrors[field] && (
      <p className="error" id={`${id}-${field}-error`} role="alert">
        {fieldErrors[field]}
      </p>
    )

  async function handleDelete() {
    if (!confirm('Delete your account and all saved books and reading tests? This cannot be undone.')) {
      return
    }
    try {
      await usersApi.deleteMyAccount()
      logout()
      navigate('/login')
    } catch {
      setError('Could not delete your account.')
    }
  }

  return (
    <div className="page">
      <h1>Profile</h1>

      <div className="profile-cards">
        <section className="profile-section">
          <div>
            <h2>Account</h2>
            <p className="muted">
              {savedBooks} {savedBooks === 1 ? 'book' : 'books'} saved
            </p>
          </div>

          <form onSubmit={handleSave} className="form" noValidate>
            <label>
              Email
              <input
                ref={emailInput}
                type="email"
                autoComplete="email"
                required
                aria-invalid={fieldErrors.email !== undefined}
                aria-describedby={fieldErrors.email ? `${id}-email-error` : undefined}
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value)
                  clearFieldError('email')
                  // The password field goes away with the change, so don't keep what was in it.
                  if (e.target.value.trim() === savedEmail) {
                    setCurrentPassword('')
                    clearFieldError('currentPassword')
                  }
                }}
              />
            </label>
            {errorFor('email')}
            {emailChanged && (
              <label>
                Current password, to confirm the new email
                <input
                  ref={passwordInput}
                  type="password"
                  autoComplete="current-password"
                  required
                  aria-invalid={fieldErrors.currentPassword !== undefined}
                  aria-describedby={fieldErrors.currentPassword ? `${id}-currentPassword-error` : undefined}
                  value={currentPassword}
                  onChange={(e) => {
                    setCurrentPassword(e.target.value)
                    clearFieldError('currentPassword')
                  }}
                />
              </label>
            )}
            {errorFor('currentPassword')}
            <label>
              Display name
              <input
                type="text"
                aria-invalid={fieldErrors.displayName !== undefined}
                aria-describedby={fieldErrors.displayName ? `${id}-displayName-error` : undefined}
                value={displayName}
                onChange={(e) => {
                  setDisplayName(e.target.value)
                  clearFieldError('displayName')
                }}
              />
            </label>
            {errorFor('displayName')}
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            {message && (
              <p className="success" role="status">
                {message}
              </p>
            )}
            <button type="submit" className="btn" disabled={saving}>
              {saving ? 'Saving…' : 'Save changes'}
            </button>
          </form>
        </section>

        <ChangePasswordSection email={savedEmail} />

        <section className="profile-section">
          <div>
            <h2>Import books</h2>
            <p className="muted">Bring your shelves, ratings and reviews over from Goodreads.</p>
          </div>
          <Link to="/import" className="btn btn-secondary">
            Import from Goodreads
          </Link>
        </section>

        <section className="profile-section">
          <div>
            <h2>Delete account</h2>
            <p className="muted">
              Permanently removes your account, saved books, and reading tests. This cannot be undone.
            </p>
          </div>
          <button className="btn btn-danger" onClick={handleDelete}>
            Delete account
          </button>
        </section>
      </div>
    </div>
  )
}

function ChangePasswordSection({ email }: { email: string }) {
  const { changePassword } = useAuth()
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [currentError, setCurrentError] = useState<string | null>(null)
  const [newError, setNewError] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [changed, setChanged] = useState(false)
  const [saving, setSaving] = useState(false)
  const currentInput = useRef<HTMLInputElement>(null)
  const newInput = useRef<HTMLInputElement>(null)
  const id = useId()

  function showFieldErrors(current: string | null, next: string | null) {
    setCurrentError(current)
    setNewError(next)
    if (current) currentInput.current?.focus()
    else if (next) newInput.current?.focus()
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setChanged(false)
    const missing = currentPassword ? null : 'Enter your current password.'
    const invalid = newPasswordError(newPassword)
    showFieldErrors(missing, invalid)
    if (missing || invalid) return
    setSaving(true)
    try {
      await changePassword(currentPassword, newPassword)
      setCurrentPassword('')
      setNewPassword('')
      setChanged(true)
    } catch (err) {
      const fields = err instanceof ApiError ? err.validationErrors : null
      if (err instanceof ApiError && err.code === 'INVALID_CURRENT_PASSWORD') showFieldErrors(err.message, null)
      else if (fields?.currentPassword || fields?.newPassword) {
        showFieldErrors(fields.currentPassword ?? null, fields.newPassword ?? null)
      } else setError(err instanceof ApiError ? err.message : 'Could not change your password.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="profile-section">
      <div>
        <h2>Change password</h2>
        <p className="muted">Your other devices will have to log in again.</p>
      </div>

      <form onSubmit={handleSubmit} className="form" noValidate>
        {/* Tells password managers which account this is. */}
        <input type="text" name="username" autoComplete="username" value={email} readOnly hidden />
        <label>
          Current password
          <input
            ref={currentInput}
            type="password"
            autoComplete="current-password"
            required
            aria-invalid={currentError !== null}
            aria-describedby={currentError ? `${id}-current-error` : undefined}
            value={currentPassword}
            onChange={(e) => {
              setCurrentPassword(e.target.value)
              setCurrentError(null)
            }}
          />
        </label>
        {currentError && (
          <p className="error" id={`${id}-current-error`} role="alert">
            {currentError}
          </p>
        )}
        <PasswordField
          ref={newInput}
          value={newPassword}
          error={newError}
          onChange={(value) => {
            setNewPassword(value)
            setNewError(null)
          }}
        />
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {changed && (
          <p className="success" role="status">
            Password changed.
          </p>
        )}
        <button type="submit" className="btn" disabled={saving}>
          {saving ? 'Changing…' : 'Change password'}
        </button>
      </form>
    </section>
  )
}
