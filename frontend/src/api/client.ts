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

async function refreshAccessToken(): Promise<boolean> {
  const refreshToken = getRefreshToken()
  if (!refreshToken) return false

  const response = await fetch(`${BASE_URL}/api/auth/refresh`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refreshToken }),
  })

  if (!response.ok) return false

  storeTokens(await response.json())
  return true
}

interface RequestOptions {
  method?: string
  body?: unknown
  auth?: boolean // defaults to true
}

/**
 * Calls the ShelfLife API. Attaches the access token unless `auth: false`.
 * On a 401 (and only once per call) it tries a silent refresh and retries;
 * if that also fails, it clears tokens and notifies the registered handler.
 */
export async function apiFetch<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, auth = true } = options

  const doFetch = () => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    if (auth) {
      const token = getAccessToken()
      if (token) headers.Authorization = `Bearer ${token}`
    }
    return fetch(`${BASE_URL}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  }

  let response = await doFetch()

  if (response.status === 401 && auth) {
    const refreshed = await refreshAccessToken()
    if (refreshed) {
      response = await doFetch()
    } else {
      clearTokens()
      unauthorizedHandler?.()
    }
  }

  if (!response.ok) {
    throw new ApiError(response.status, await parseErrorBody(response))
  }

  if (response.status === 204) {
    return undefined as T
  }

  return response.json()
}
