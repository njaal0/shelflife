import { apiFetch, replaceTokens } from './client'
import type { PasswordChangeRequest, UserResponse, UserUpdateRequest } from './types'

export function getMyProfile(): Promise<UserResponse> {
  return apiFetch('/api/users/me')
}

export function updateMyProfile(request: UserUpdateRequest): Promise<UserResponse> {
  return apiFetch('/api/users/me', { method: 'PUT', body: request })
}

/** Also stores the new tokens that come back, as the old refresh tokens stop working. */
export function changeMyPassword(userId: string, request: PasswordChangeRequest): Promise<void> {
  return replaceTokens(userId, '/api/users/me/password', { method: 'PUT', body: request })
}

export function deleteMyAccount(): Promise<void> {
  return apiFetch('/api/users/me', { method: 'DELETE' })
}
