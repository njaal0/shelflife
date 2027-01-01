import { apiFetch } from './client'
import type { AuthResponse, LoginRequest, PasswordResetConfirmRequest, RegisterRequest } from './types'

export function register(request: RegisterRequest): Promise<AuthResponse> {
  return apiFetch('/api/auth/register', { method: 'POST', body: request, auth: false })
}

export function login(request: LoginRequest): Promise<AuthResponse> {
  return apiFetch('/api/auth/login', { method: 'POST', body: request, auth: false })
}

export function logout(refreshToken: string): Promise<void> {
  return apiFetch('/api/auth/logout', { method: 'POST', body: { refreshToken }, auth: false })
}

/** Succeeds whether or not there is an account for the address. */
export function requestPasswordReset(email: string): Promise<void> {
  return apiFetch('/api/auth/password-reset/request', { method: 'POST', body: { email }, auth: false })
}

export function confirmPasswordReset(request: PasswordResetConfirmRequest): Promise<void> {
  return apiFetch('/api/auth/password-reset/confirm', { method: 'POST', body: request, auth: false })
}
