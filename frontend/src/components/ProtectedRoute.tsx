import { Navigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { AccountLoadError } from './AccountLoadError'
import { Spinner } from './EmptyState'

export function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, loading, loadFailed } = useAuth()

  if (loading) {
    return (
      <div className="page" style={{ alignItems: 'center', paddingTop: '3rem' }}>
        <Spinner />
      </div>
    )
  }
  if (loadFailed) return <AccountLoadError />
  if (!user) return <Navigate to="/login" replace />

  return <>{children}</>
}
