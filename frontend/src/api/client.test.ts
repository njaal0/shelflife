import { beforeEach, describe, expect, it, vi } from 'vitest'
import { apiFetch, ApiError, getAccessToken, getRefreshToken, replaceTokens, setUnauthorizedHandler } from './client'
import { deferred, fakeApi, json, signIn, token, tokens } from '../test/fakeApi'

const unauthorized = () => json({ code: 'UNAUTHORIZED', message: 'no', timestamp: '', validationErrors: null }, 401)
const onUnauthorized = vi.fn()

beforeEach(() => {
  onUnauthorized.mockClear()
  setUnauthorizedHandler(onUnauthorized)
  signIn('u1')
})

describe('401 handling', () => {
  it('shares one refresh between simultaneous requests', async () => {
    const gate = deferred<void>()
    const api = fakeApi(async ({ path, token: sent }) => {
      if (path === '/api/auth/refresh') {
        await gate.promise
        return json(tokens('u1', 'b'))
      }
      return sent === token('u1', 'b') ? json({ path }) : unauthorized()
    })
    const all = Promise.all([apiFetch('/one'), apiFetch('/two'), apiFetch('/three')])
    await vi.waitFor(() => expect(api.calls).toHaveLength(4))
    gate.resolve()
    await expect(all).resolves.toEqual([{ path: '/one' }, { path: '/two' }, { path: '/three' }])
    expect(api.count('POST', '/api/auth/refresh')).toBe(1)
    expect(onUnauthorized).not.toHaveBeenCalled()
  })

  it('does not refresh again for a 401 that arrives after the refresh finished', async () => {
    const slow = deferred()
    const api = fakeApi(({ path, token: sent }) => {
      if (path === '/api/auth/refresh') return json(tokens('u1', 'b'))
      if (sent === token('u1', 'b')) return json({})
      return path === '/slow' ? slow.promise : unauthorized()
    })
    const late = apiFetch('/slow')
    await apiFetch('/fast')
    slow.resolve(unauthorized())
    await late
    expect(api.count('POST', '/api/auth/refresh')).toBe(1)
  })

  it('clears the tokens and reports when the refresh is refused', async () => {
    fakeApi(() => unauthorized())
    await expect(apiFetch('/one')).rejects.toBeInstanceOf(ApiError)
    expect(getAccessToken()).toBeNull()
    expect(onUnauthorized).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['a rate limit', () => json({ code: 'RATE_LIMITED', message: 'slow down' }, 429)],
    ['a server error', () => json({ code: 'X', message: 'boom' }, 503)],
    ['a network failure', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['a timeout', () => Promise.reject(new DOMException('timed out', 'TimeoutError'))],
  ])('keeps the tokens when the refresh ends in %s', async (_, answer) => {
    const api = fakeApi(({ path }) => (path === '/api/auth/refresh' ? answer() : unauthorized()))
    await expect(apiFetch('/one')).rejects.toThrow()
    expect(getRefreshToken()).toBe('r-u1-a')
    expect(onUnauthorized).not.toHaveBeenCalled()
    // And the next request tries again.
    await expect(apiFetch('/one')).rejects.toThrow()
    expect(api.count('POST', '/api/auth/refresh')).toBe(2)
  })

  it('never replays a request as a different user', async () => {
    const slow = deferred()
    const api = fakeApi(() => slow.promise)
    const request = apiFetch('/api/books', { method: 'POST', body: {} })
    signIn('u2')
    slow.resolve(unauthorized())
    await expect(request).rejects.toMatchObject({ status: 401 })
    expect(api.calls).toHaveLength(1)
    expect(getAccessToken()).toBe(token('u2'))
  })
})

describe('successful responses without a body', () => {
  it.each([202, 204, 200])('resolves for a %i', async (status) => {
    fakeApi(() => new Response(null, { status }))
    await expect(apiFetch('/one')).resolves.toBeUndefined()
  })
})

describe('replacing the tokens', () => {
  const path = '/api/users/me/password'
  const change = () => replaceTokens('u1', path, { method: 'PUT', body: {} })

  /** Like the backend: a replacement revokes every refresh token from before it. */
  function backend() {
    const refreshing = deferred<void>()
    const replacing = deferred<void>()
    let valid = 'r-u1-a'
    const expired = new Set([token('u1')])
    const api = fakeApi(async (call) => {
      if (call.path === '/api/auth/refresh') {
        await refreshing.promise
        if (call.body.refreshToken !== valid) return unauthorized()
        valid = 'r-u1-b'
        return json(tokens('u1', 'b'))
      }
      if (call.path === path) {
        valid = 'r-u1-c'
        await replacing.promise
        return json(tokens('u1', 'c'))
      }
      return expired.has(call.token!) ? unauthorized() : json({ token: call.token })
    })
    return { api, refreshing, replacing }
  }
  const settled = () => new Promise((resolve) => setTimeout(resolve, 0))

  it('makes a request that expires meanwhile wait for the new tokens', async () => {
    const { api, refreshing, replacing } = backend()
    refreshing.resolve()
    const changing = change()
    const other = apiFetch('/one')
    await settled()
    replacing.resolve()
    await changing
    await expect(other).resolves.toEqual({ token: token('u1', 'c') })
    expect(api.count('POST', '/api/auth/refresh')).toBe(0)
    expect(onUnauthorized).not.toHaveBeenCalled()
    expect(getRefreshToken()).toBe('r-u1-c')
  })

  it('waits for a refresh that is already running, and then wins', async () => {
    const { refreshing, replacing } = backend()
    const other = apiFetch('/one')
    await settled()
    const changing = change()
    await settled()
    refreshing.resolve()
    await settled()
    replacing.resolve()
    await changing
    await expect(other).resolves.toEqual({ token: token('u1', 'b') })
    expect(onUnauthorized).not.toHaveBeenCalled()
    expect(getAccessToken()).toBe(token('u1', 'c'))
    expect(getRefreshToken()).toBe('r-u1-c')
  })

  it('can refresh for its own request', async () => {
    const api = fakeApi((call) => {
      if (call.path === '/api/auth/refresh') return json(tokens('u1', 'b'))
      return call.token === token('u1') ? unauthorized() : json(tokens('u1', 'c'))
    })
    await change()
    expect(api.calls.map((c) => c.path)).toEqual([path, '/api/auth/refresh', path])
    expect(getRefreshToken()).toBe('r-u1-c')
  })

  it.each([
    ['another user has signed in', () => signIn('u2'), token('u2')],
    ['the user has logged out', () => localStorage.clear(), null],
  ])('does not store the new tokens when %s', async (_, leave, expected) => {
    const { replacing } = backend()
    const changing = change()
    await settled()
    leave()
    replacing.resolve()
    await changing
    expect(getAccessToken()).toBe(expected)
  })

  it('is not sent when another user signs in while it waits', async () => {
    const { api, refreshing } = backend()
    const other = apiFetch('/one').catch(() => {})
    await settled()
    const changing = change()
    signIn('u2')
    refreshing.resolve()
    await expect(changing).rejects.toThrow('signed-in user changed')
    await other
    expect(api.count('PUT', path)).toBe(0)
  })
})
