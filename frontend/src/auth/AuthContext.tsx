import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import * as authApi from '../api/auth'
import { clearTokens, getAccessToken, getRefreshToken, setUnauthorizedHandler, storeTokens } from '../api/client'
import * as usersApi from '../api/users'
import type { UserResponse } from '../api/types'

interface AuthContextValue {
  user: UserResponse | null
  loading: boolean
  login: (email: string, password: string) => Promise<void>
  register: (email: string, password: string, displayName?: string) => Promise<void>
  logout: () => void
  refreshProfile: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserResponse | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    setUnauthorizedHandler(() => setUser(null))

    if (getAccessToken()) {
      usersApi
        .getMyProfile()
        .then(setUser)
        .catch(() => setUser(null))
        .finally(() => setLoading(false))
    } else {
      setLoading(false)
    }
  }, [])

  async function login(email: string, password: string) {
    const auth = await authApi.login({ email, password })
    storeTokens(auth)
    setUser(await usersApi.getMyProfile())
  }

  async function register(email: string, password: string, displayName?: string) {
    const auth = await authApi.register({ email, password, displayName })
    storeTokens(auth)
    setUser(await usersApi.getMyProfile())
  }

  function logout() {
    const refreshToken = getRefreshToken()
    clearTokens()
    setUser(null)
    if (refreshToken) {
      // Best-effort: revoke server-side so the refresh token can't be replayed.
      authApi.logout(refreshToken).catch(() => {})
    }
  }

  async function refreshProfile() {
    setUser(await usersApi.getMyProfile())
  }

  return (
    <AuthContext.Provider value={{ user, loading, login, register, logout, refreshProfile }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within an AuthProvider')
  return ctx
}
