import { Navigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'

export function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth()

  if (loading) return <p className="status">Loading…</p>
  if (!user) return <Navigate to="/login" replace />

  return <>{children}</>
}
