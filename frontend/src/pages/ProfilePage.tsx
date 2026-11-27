import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import * as usersApi from '../api/users'
import { ApiError } from '../api/client'

export function ProfilePage() {
  const { user, logout, refreshProfile } = useAuth()
  const navigate = useNavigate()
  const [email, setEmail] = useState(user?.email ?? '')
  const [displayName, setDisplayName] = useState(user?.displayName ?? '')
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  if (!user) return null

  async function handleSave(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setMessage(null)
    setSaving(true)
    try {
      await usersApi.updateMyProfile({ email, displayName })
      await refreshProfile()
      setMessage('Profile updated.')
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not update your profile.')
    } finally {
      setSaving(false)
    }
  }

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
      <p className="muted">
        {user.totalBooks} book{user.totalBooks === 1 ? '' : 's'} saved
      </p>

      <form onSubmit={handleSave} className="form">
        <label>
          Email
          <input type="email" value={email ?? ''} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label>
          Display name
          <input type="text" value={displayName ?? ''} onChange={(e) => setDisplayName(e.target.value)} />
        </label>
        {error && <p className="error">{error}</p>}
        {message && <p className="status">{message}</p>}
        <button type="submit" disabled={saving}>
          {saving ? 'Saving…' : 'Save'}
        </button>
      </form>

      <hr />
      <button className="danger" onClick={handleDelete}>
        Delete account
      </button>
    </div>
  )
}
