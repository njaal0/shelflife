import { beforeEach, describe, expect, it, vi } from 'vitest'
import { deferred, fakeApi, json, signIn, token, tokens } from '../test/fakeApi'
import { installLocks } from '../test/fakeLocks'

const PASSWORD = '/api/users/me/password'
const unauthorized = () => json({ code: 'UNAUTHORIZED', message: 'no', timestamp: '', validationErrors: null }, 401)
const settled = () => new Promise((resolve) => setTimeout(resolve, 0))

/** Two module instances share localStorage but nothing else, like two tabs. */
async function openTabs() {
  const onUnauthorized = vi.fn()
  const open = async () => {
    vi.resetModules()
    const tab = await import('./client')
    tab.setUnauthorizedHandler(onUnauthorized)
    const changePassword = () => tab.replaceTokens('u1', PASSWORD, { method: 'PUT', body: {} })
    return { ...tab, changePassword }
  }
  return { a: await open(), b: await open(), onUnauthorized }
}

/**
 * Like the real one: a refresh token works once, and a new password revokes the earlier ones.
 * What a request does is decided as it arrives, and `gates` hold back its answer.
 */
function backend(gates: Partial<Record<'refresh1' | 'refresh2' | 'password', Promise<unknown>>> = {}) {
  let valid = 'a'
  let refreshes = 0
  return fakeApi(async ({ path, body, token: sent }) => {
    if (path === '/api/auth/refresh') {
      refreshes += 1
      const accepted = body.refreshToken === `r-u1-${valid}`
      if (accepted) valid = `refreshed${refreshes}`
      const answer = accepted ? json(tokens('u1', valid)) : unauthorized()
      await gates[`refresh${refreshes}` as 'refresh1' | 'refresh2']
      return answer
    }
    // The first access token has expired.
    if (sent === token('u1', 'a')) return unauthorized()
    if (path === PASSWORD) {
      valid = 'changed'
      await gates.password
      return json(tokens('u1', valid))
    }
    return json({ path })
  })
}

beforeEach(() => {
  installLocks()
  signIn('u1')
})

describe('two tabs whose access token expires together', () => {
  it.each([
    ['last', ['refresh2', 'refresh1']],
    ['first', ['refresh1', 'refresh2']],
  ] as const)('both stay logged in when the winner is answered %s', async (_, order) => {
    const gates = { refresh1: deferred<void>(), refresh2: deferred<void>() }
    const api = backend({ refresh1: gates.refresh1.promise, refresh2: gates.refresh2.promise })
    const { a, b, onUnauthorized } = await openTabs()
    const both = Promise.all([a.apiFetch('/one'), b.apiFetch('/two')])
    both.catch(() => {})
    await settled()
    for (const gate of order) {
      gates[gate].resolve()
      await settled()
    }
    await expect(both).resolves.toEqual([{ path: '/one' }, { path: '/two' }])
    expect(api.count('POST', '/api/auth/refresh')).toBe(1)
    expect(onUnauthorized).not.toHaveBeenCalled()
    expect(a.getRefreshToken()).toBe('r-u1-refreshed1')
  })

  it('lets the second tab try when the first could not refresh', async () => {
    const first = deferred()
    let refreshes = 0
    fakeApi(({ path, token: sent }) => {
      if (path === '/api/auth/refresh') return ++refreshes === 1 ? first.promise : json(tokens('u1', 'b'))
      return sent === token('u1', 'b') ? json({}) : unauthorized()
    })
    const { a, b } = await openTabs()
    const one = a.apiFetch('/one')
    one.catch(() => {})
    const two = b.apiFetch('/two')
    await settled()
    first.resolve(json({ code: 'X', message: 'down' }, 503))
    await expect(one).rejects.toThrow('could not be renewed')
    await expect(two).resolves.toEqual({})
  })
})

it('gives up on a refresh that gets no answer, so the other tab can go on', async () => {
  const timeout = new AbortController()
  const timeoutAfter = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(timeout.signal)
  let refreshes = 0
  vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
    if (!url.endsWith('/api/auth/refresh')) {
      const fresh = (init.headers as Record<string, string>).Authorization === `Bearer ${token('u1', 'b')}`
      return Promise.resolve(fresh ? json({}) : unauthorized())
    }
    refreshes += 1
    if (refreshes > 1) return Promise.resolve(json(tokens('u1', 'b')))
    return new Promise((_, reject) => init.signal!.addEventListener('abort', () => reject(init.signal!.reason)))
  })
  const { a, b, onUnauthorized } = await openTabs()
  const one = a.apiFetch('/one')
  one.catch(() => {})
  const two = b.apiFetch('/two')
  await settled()
  expect(refreshes).toBe(1)
  expect(timeoutAfter).toHaveBeenCalledWith(30_000)
  timeout.abort(new DOMException('timed out', 'TimeoutError'))
  await expect(one).rejects.toThrow('timed out')
  await expect(two).resolves.toEqual({})
  expect(onUnauthorized).not.toHaveBeenCalled()
  timeoutAfter.mockRestore()
})

describe('a password change in one tab', () => {
  it('waits for a refresh in the other', async () => {
    const refresh1 = deferred<void>()
    const api = backend({ refresh1: refresh1.promise })
    const { a, b, onUnauthorized } = await openTabs()
    const one = a.apiFetch('/one')
    await settled()
    const changing = b.changePassword()
    await settled()
    expect(api.count('PUT', PASSWORD)).toBe(0)
    refresh1.resolve()
    await Promise.all([one, changing])
    expect(onUnauthorized).not.toHaveBeenCalled()
    expect(a.getAccessToken()).toBe(token('u1', 'changed'))
    expect(a.getRefreshToken()).toBe('r-u1-changed')
  })

  it('makes a refresh in the other wait, and then unnecessary', async () => {
    const password = deferred<void>()
    const api = backend({ password: password.promise })
    const { a, b, onUnauthorized } = await openTabs()
    // Its own request expires too, and is refreshed without asking for the lock it holds.
    const changing = b.changePassword()
    await vi.waitFor(() => expect(api.count('PUT', PASSWORD)).toBe(2))
    signIn('u1') // the other tab still sends the expired token
    const one = a.apiFetch('/one')
    await settled()
    password.resolve()
    await changing
    await expect(one).resolves.toEqual({ path: '/one' })
    expect(api.count('POST', '/api/auth/refresh')).toBe(1)
    expect(onUnauthorized).not.toHaveBeenCalled()
    expect(a.getRefreshToken()).toBe('r-u1-changed')
  })
})

describe('while a tab waits for the lock', () => {
  it.each([
    ['logging out', () => localStorage.clear(), null],
    ['switching user', () => signIn('u2'), token('u2')],
  ])('%s stops its refresh, its retry and its password change', async (_, leave, expected) => {
    const refresh1 = deferred<void>()
    const api = backend({ refresh1: refresh1.promise })
    const { a, b, onUnauthorized } = await openTabs()
    const requests = [a.apiFetch('/one'), b.apiFetch('/two')]
    requests.forEach((request) => request.catch(() => {}))
    await settled()
    const changing = b.changePassword()
    changing.catch(() => {})
    leave()
    refresh1.resolve()
    for (const request of requests) await expect(request).rejects.toMatchObject({ status: 401 })
    await expect(changing).rejects.toThrow('signed-in user changed')
    expect(api.calls.map((c) => c.path)).toEqual(['/one', '/two', '/api/auth/refresh'])
    expect(onUnauthorized).not.toHaveBeenCalled()
    expect(a.getAccessToken()).toBe(expected)
  })
})
