import type { AuthResponse, ErrorResponse } from './types'

const BASE_URL = import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:8080'

const ACCESS_TOKEN_KEY = 'shelflife.accessToken'
const REFRESH_TOKEN_KEY = 'shelflife.refreshToken'

export function getAccessToken(): string | null {
  return localStorage.getItem(ACCESS_TOKEN_KEY)
}

export function getRefreshToken(): string | null {
  return localStorage.getItem(REFRESH_TOKEN_KEY)
}

export function storeTokens(auth: AuthResponse): void {
  localStorage.setItem(ACCESS_TOKEN_KEY, auth.accessToken)
  localStorage.setItem(REFRESH_TOKEN_KEY, auth.refreshToken)
}

export function clearTokens(): void {
  localStorage.removeItem(ACCESS_TOKEN_KEY)
  localStorage.removeItem(REFRESH_TOKEN_KEY)
}

/** The user id an access token was issued to, or null when it can't be read. */
export function tokenUserId(token: string | null): string | null {
  const payload = token?.split('.')[1]
  if (!payload) return null
  try {
    return JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/'))).sub ?? null
  } catch {
    return null
  }
}

/**
 * Whether the stored access token was issued to someone else. That happens before `user`
 * changes in AuthContext, while a new login completes or when another tab signs in.
 */
export function tokenBelongsToAnother(userId: string): boolean {
  const tokenUser = tokenUserId(getAccessToken())
  return tokenUser !== null && tokenUser !== userId // if unreadable, the backend decides
}

export class ApiError extends Error {
  code: string
  status: number
  validationErrors: Record<string, string> | null

  constructor(status: number, body: ErrorResponse) {
    super(body.message)
    this.code = body.code
    this.status = status
    this.validationErrors = body.validationErrors
  }
}

// Called when a request fails even after a refresh attempt — lets AuthContext
// clear its state and send the user back to login without a circular import.
let unauthorizedHandler: (() => void) | null = null
export function setUnauthorizedHandler(handler: () => void): void {
  unauthorizedHandler = handler
}

async function parseErrorBody(response: Response): Promise<ErrorResponse> {
  try {
    return await response.json()
  } catch {
    return { code: 'UNKNOWN', message: response.statusText, timestamp: '', validationErrors: null }
  }
}

const TOKEN_LOCK = 'shelflife.tokens'
/** Generous, and only there so that one stuck connection can't hold the lock forever. */
const REFRESH_TIMEOUT_MS = 30_000

/**
 * Runs one thing at a time across every tab, as they share the stored tokens. Not re-entrant:
 * asking for the lock again inside `run` would wait forever. Browsers only offer locks on
 * https and localhost; without them each tab looks after itself.
 */
async function withTokenLock<T>(run: () => Promise<T>): Promise<T> {
  return navigator.locks ? await navigator.locks.request(TOKEN_LOCK, run) : run()
}

/**
 * Replaces the stored tokens after `failedToken` was refused. Does nothing when they have
 * already changed. Ends the session only when the backend says that it is over, and throws
 * when it can't tell. Call it through refreshOnce, unless the token lock is already held.
 */
async function refreshTokens(failedToken: string | null): Promise<void> {
  // While this waited for the lock, another tab may have refreshed, logged out or switched user.
  if (getAccessToken() !== failedToken) return

  const refreshToken = getRefreshToken()
  if (refreshToken) {
    const response = await fetch(`${BASE_URL}/api/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken }),
      signal: AbortSignal.timeout(REFRESH_TIMEOUT_MS), // throws, so the tokens stay
    })
    // Not an ApiError, as this says nothing about the request that needed the refresh.
    if (!response.ok && response.status !== 401) throw new Error('The session could not be renewed')
    const tokens: AuthResponse | null = response.ok ? await response.json() : null
    // Logged out or switched user meanwhile, so this answer is no longer about the stored tokens.
    if (getRefreshToken() !== refreshToken) return
    if (tokens) {
      storeTokens(tokens)
      return
    }
  }
  clearTokens()
  unauthorizedHandler?.()
}

// Refresh tokens are single-use, so requests that expire together must share one refresh.
let refreshInFlight: Promise<void> | null = null
function refreshOnce(failedToken: string | null): Promise<void> {
  refreshInFlight ??= withTokenLock(() => refreshTokens(failedToken)).finally(() => {
    refreshInFlight = null
  })
  return refreshInFlight
}

// Set while a request that replaces the tokens is running.
let replacementInFlight: Promise<void> | null = null

/**
 * Sends a request that revokes the user's refresh tokens and answers with a new pair, and stores
 * that pair. Never overlaps with a refresh: one using the revoked token would log the user out.
 */
export function replaceTokens(userId: string, path: string, options: RequestOptions): Promise<void> {
  async function replace() {
    if (!getAccessToken() || tokenBelongsToAnother(userId)) {
      throw new Error('The signed-in user changed before this was saved')
    }
    const tokens = await apiFetch<AuthResponse>(path, { ...options, replacesTokens: true })
    // Logged out or switched user meanwhile, so these tokens are no longer wanted.
    if (getAccessToken() && !tokenBelongsToAnother(userId)) storeTokens(tokens)
  }
  async function run() {
    await refreshInFlight?.catch(() => {}) // the lock does this too, where there is one
    await withTokenLock(replace)
  }
  replacementInFlight = run().finally(() => {
    replacementInFlight = null
  })
  return replacementInFlight
}

interface RequestOptions {
  method?: string
  body?: unknown
  auth?: boolean // defaults to true
  replacesTokens?: boolean // only for replaceTokens, which already holds the token lock
}

/**
 * Calls the ShelfLife API. Attaches the access token unless `auth: false`.
 * On a 401 (and only once per call) it retries with a refreshed token, never as a
 * different user. If the backend refuses the refresh, the tokens are cleared and the registered
 * handler is told. If the refresh fails in any other way, so does this call, and they stay.
 */
export async function apiFetch<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, auth = true, replacesTokens = false } = options

  const doFetch = (token: string | null) => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    if (token) headers.Authorization = `Bearer ${token}`
    return fetch(`${BASE_URL}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  }

  const sentToken = auth ? getAccessToken() : null
  let response = await doFetch(sentToken)

  if (response.status === 401 && auth) {
    // The stored refresh token may be revoked already, with the new one still on its way.
    if (!replacesTokens) await replacementInFlight?.catch(() => {})
    // A different stored token means another request already refreshed it, or the user changed.
    if (getAccessToken() === sentToken) await (replacesTokens ? refreshTokens : refreshOnce)(sentToken)
    const token = getAccessToken()
    if (token && token !== sentToken && (!sentToken || tokenUserId(token) === tokenUserId(sentToken))) {
      response = await doFetch(token)
    }
  }

  if (!response.ok) {
    throw new ApiError(response.status, await parseErrorBody(response))
  }

  // Some successful responses have no body, such as a 202 or 204.
  const text = await response.text()
  return (text ? JSON.parse(text) : undefined) as T
}
