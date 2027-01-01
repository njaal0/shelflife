import { act, renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { AuthProvider, useAuth } from './AuthContext'
import { aUser, deferred, fakeApi, json, signIn, token, tokens, type Call } from '../test/fakeApi'

const second = aUser({ id: 'u2', email: 'u2@example.test', dailyReadingMinutes: 20 })

/** Signs in user 1. `held` picks the request of theirs to answer late. */
async function render(held: (call: Call, profileLoads: number) => boolean) {
  const late = deferred()
  let profileLoads = 0
  const api = fakeApi((call) => {
    if (call.path === '/api/auth/login') return json(tokens('u2'))
    if (call.path !== '/api/users/me') throw new Error(`unexpected ${call.method} ${call.path}`)
    if (call.token === token('u2')) return json(second)
    if (call.method === 'GET') profileLoads += 1
    return held(call, profileLoads) ? late.promise : json(aUser())
  })
  signIn('u1')
  const { result } = renderHook(() => useAuth(), { wrapper: AuthProvider })
  await waitFor(() => expect(result.current.user?.id).toBe('u1'))
  return { api, late, result }
}

describe('a response for a user who is no longer signed in', () => {
  it('is ignored when it comes from saving their profile', async () => {
    const { api, late, result } = await render((call) => call.method === 'PUT')
    let save!: Promise<unknown>
    act(() => {
      save = result.current.updateProfile({ dailyReadingMinutes: 45 })
    })
    await act(() => result.current.login('u2@example.test', 'x'))
    await act(async () => {
      late.resolve(json(aUser({ dailyReadingMinutes: 45 })))
      await save
    })
    expect(api.count('PUT', '/api/users/me')).toBe(1)
    expect(result.current.user).toEqual(second)
  })

  it('is ignored when it comes from refreshing their profile', async () => {
    const { late, result } = await render((_, profileLoads) => profileLoads === 2)
    let refresh!: Promise<void>
    act(() => {
      refresh = result.current.refreshProfile()
    })
    await act(() => result.current.login('u2@example.test', 'x'))
    await act(async () => {
      late.resolve(json(aUser()))
      await refresh
    })
    expect(result.current.user).toEqual(second)
  })
})

describe('changing the password', () => {
  it('is refused when the stored tokens belong to someone else', async () => {
    const { api, result } = await render(() => false)
    signIn('u2')
    await expect(result.current.changePassword('old-password', 'new-password')).rejects.toThrow('signed-in user changed')
    expect(api.count('PUT', '/api/users/me/password')).toBe(0)
    expect(localStorage.getItem('shelflife.accessToken')).toBe(token('u2'))
  })
})

it('ignores the first profile load when the user logged out before it finished', async () => {
  const late = deferred()
  fakeApi((call) => (call.path === '/api/users/me' ? late.promise : json(null, 204)))
  signIn('u1')
  const { result } = renderHook(() => useAuth(), { wrapper: AuthProvider })
  act(() => result.current.logout())
  await act(async () => late.resolve(json(aUser())))
  await waitFor(() => expect(result.current.loading).toBe(false))
  expect(result.current.user).toBeNull()
})

describe('when the profile can’t be loaded after the tokens were stored', () => {
  /** `down` decides whether loading the profile fails. */
  async function start(state: { down: boolean; over?: boolean }) {
    const api = fakeApi((call) => {
      if (call.path === '/api/auth/login' || call.path === '/api/auth/register') return json(tokens('u2'))
      if (call.path === '/api/auth/logout') return json(null, 204)
      if (state.over) return json({ code: 'UNAUTHORIZED', message: 'no' }, 401)
      if (state.down) return json({ code: 'X', message: 'down' }, 503)
      return json(call.token === token('u2') ? second : aUser())
    })
    const { result } = renderHook(() => useAuth(), { wrapper: AuthProvider })
    await waitFor(() => expect(result.current.loading).toBe(false))
    return { api, result }
  }

  it.each(['login', 'register'] as const)('%s succeeds, and the profile can be loaded again', async (action) => {
    const state = { down: true }
    const { api, result } = await start(state)
    await act(() => result.current[action]('u2@example.test', 'x'))
    expect(result.current).toMatchObject({ user: null, loadFailed: true })
    expect(localStorage.getItem('shelflife.accessToken')).toBe(token('u2'))
    state.down = false
    await act(() => result.current.retryLoad())
    expect(result.current).toMatchObject({ user: second, loadFailed: false })
    expect(api.count('POST', `/api/auth/${action}`)).toBe(1)
  })

  it('does not go on showing who was signed in before', async () => {
    const state = { down: false }
    signIn('u1')
    const { result } = await start(state)
    await waitFor(() => expect(result.current.user?.id).toBe('u1'))
    state.down = true
    await act(() => result.current.login('u2@example.test', 'x'))
    expect(result.current).toMatchObject({ user: null, loadFailed: true })
  })

  it('forgets about it once a login succeeds, and when the session ends', async () => {
    const state = { down: true, over: false }
    signIn('u1')
    const { result } = await start(state)
    expect(result.current.loadFailed).toBe(true)
    state.down = false
    await act(() => result.current.login('u2@example.test', 'x'))
    expect(result.current).toMatchObject({ user: second, loadFailed: false })
    state.over = true
    await act(() => result.current.refreshProfile().catch(() => {}))
    expect(result.current).toMatchObject({ user: null, loadFailed: false })
  })

  it('is no longer a failure when the session turns out to be over', async () => {
    const state = { down: true, over: false }
    signIn('u1')
    const { result } = await start(state)
    state.over = true
    await act(() => result.current.retryLoad())
    expect(result.current.loadFailed).toBe(false)
  })
})
