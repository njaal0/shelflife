import { apiFetch } from './client'
import type { AuthResponse, LoginRequest, RegisterRequest } from './types'

export function register(request: RegisterRequest): Promise<AuthResponse> {
  return apiFetch('/api/auth/register', { method: 'POST', body: request, auth: false })
}

export function login(request: LoginRequest): Promise<AuthResponse> {
  return apiFetch('/api/auth/login', { method: 'POST', body: request, auth: false })
}

export function logout(refreshToken: string): Promise<void> {
  return apiFetch('/api/auth/logout', { method: 'POST', body: { refreshToken }, auth: false })
}
