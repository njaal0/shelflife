import { apiFetch } from './client'
import type { UserResponse, UserUpdateRequest } from './types'

export function getMyProfile(): Promise<UserResponse> {
  return apiFetch('/api/users/me')
}

export function updateMyProfile(request: UserUpdateRequest): Promise<UserResponse> {
  return apiFetch('/api/users/me', { method: 'PUT', body: request })
}

export function deleteMyAccount(): Promise<void> {
  return apiFetch('/api/users/me', { method: 'DELETE' })
}
