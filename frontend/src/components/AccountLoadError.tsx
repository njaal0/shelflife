import { useState } from 'react'
import { useAuth } from '../auth/AuthContext'

/** Shown instead of a page when someone is logged in, but their account could not be loaded. */
export function AccountLoadError() {
  const { retryLoad, logout } = useAuth()
  const [retrying, setRetrying] = useState(false)

  async function handleRetry() {
    setRetrying(true)
    await retryLoad()
    setRetrying(false)
  }

  return (
    <div className="empty-state">
      <div role="alert">
        <p className="empty-state-title">Could not load your account</p>
        <p className="muted">You are still logged in. Check your connection, or try again in a moment.</p>
      </div>
      <button type="button" className="btn" onClick={handleRetry} disabled={retrying}>
        {retrying ? 'Trying…' : 'Try again'}
      </button>
      <button type="button" className="btn btn-ghost btn-sm" onClick={logout}>
        Log out
      </button>
    </div>
  )
}
