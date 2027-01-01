/** What is wrong with a new password, or null. Same rules as the backend's. */
export function newPasswordError(password: string): string | null {
  return password.trim() === '' || password.length < 8 || password.length > 72
    ? 'Choose a password of 8 to 72 characters.'
    : null
}
