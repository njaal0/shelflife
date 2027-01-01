import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import * as authApi from '../api/auth'
import {
  clearTokens,
  getAccessToken,
  getRefreshToken,
  setUnauthorizedHandler,
  storeTokens,
  tokenBelongsToAnother,
  tokenUserId,
} from '../api/client'
import * as usersApi from '../api/users'
import type { AuthResponse, UserResponse, UserUpdateRequest } from '../api/types'

interface AuthContextValue {
  user: UserResponse | null
  loading: boolean
  /** Whether someone is logged in but could not be loaded, for example because the backend is down. */
  loadFailed: boolean
  retryLoad: () => Promise<void>
  login: (email: string, password: string) => Promise<void>
  register: (email: string, password: string, displayName?: string) => Promise<void>
  logout: () => void
  refreshProfile: () => Promise<void>
  updateProfile: (request: UserUpdateRequest) => Promise<UserResponse>
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>
  /** Applies a change the backend has already made to this user. */
  patchUser: (userId: string, change: Partial<Omit<UserResponse, 'id'>>) => void
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadFailed, setLoadFailed] = useState(false)
  const userId = user?.id ?? null
  // Counts profile changes, so a refresh can tell that its result is out of date.
  const changeCount = useRef(0)

  const loadUser = useCallback(async () => {
    const tokenUser = tokenUserId(getAccessToken())
    try {
      const profile = await usersApi.getMyProfile()
      // Ignored when the user has logged out or switched account since.
      if (!getAccessToken() || tokenBelongsToAnother(profile.id)) return
      setUser(profile)
      setLoadFailed(false)
    } catch {
      // The tokens are gone when the session is over. Otherwise this says nothing about it.
      const token = getAccessToken()
      if (!token || tokenUserId(token) !== tokenUser) return
      // Someone who was signed in before this login must not stay on the screen.
      setUser((prev) => (prev && tokenBelongsToAnother(prev.id) ? null : prev))
      setLoadFailed(true)
    }
  }, [])

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setUser(null)
      setLoadFailed(false)
    })

    if (getAccessToken()) void loadUser().finally(() => setLoading(false))
    else setLoading(false)
  }, [loadUser])

  /** When the profile can't be loaded, the user is logged in all the same, and can retry that part. */
  async function startSession(auth: AuthResponse) {
    storeTokens(auth)
    await loadUser()
    if (!getAccessToken()) throw new Error('The session ended before the account was loaded')
  }

  async function login(email: string, password: string) {
    await startSession(await authApi.login({ email, password }))
  }

  async function register(email: string, password: string, displayName?: string) {
    await startSession(await authApi.register({ email, password, displayName }))
  }

  function logout() {
    const refreshToken = getRefreshToken()
    clearTokens()
    setUser(null)
    setLoadFailed(false)
    if (refreshToken) {
      // Best-effort: revoke server-side so the refresh token can't be replayed.
      authApi.logout(refreshToken).catch(() => {})
    }
  }

  // Stable, as other providers load their data in effects that depend on these.
  const refreshProfile = useCallback(async () => {
    const changesBefore = changeCount.current
    const profile = await usersApi.getMyProfile()
    if (changesBefore !== changeCount.current) return
    // Ignored when the user has logged out or switched account since.
    setUser((prev) => (prev?.id === profile.id ? profile : prev))
  }, [])

  const patchUser = useCallback((id: string, change: Partial<Omit<UserResponse, 'id'>>) => {
    changeCount.current += 1
    setUser((prev) => (prev?.id === id ? { ...prev, ...change } : prev))
  }, [])

  const updateProfile = useCallback(
    async (request: UserUpdateRequest) => {
      if (!userId || tokenBelongsToAnother(userId)) {
        throw new Error('The signed-in user changed before this was saved')
      }
      const profile = await usersApi.updateMyProfile(request)
      patchUser(userId, profile)
      return profile
    },
    [userId, patchUser],
  )

  const changePassword = useCallback(
    async (currentPassword: string, newPassword: string) => {
      if (!userId) throw new Error('Nobody is signed in')
      // Refuses, like updateProfile, when the signed-in user has changed.
      await usersApi.changeMyPassword(userId, { currentPassword, newPassword })
    },
    [userId],
  )

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        loadFailed: loadFailed && !user,
        retryLoad: loadUser,
        login,
        register,
        logout,
        refreshProfile,
        updateProfile,
        changePassword,
        patchUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within an AuthProvider')
  return ctx
}
