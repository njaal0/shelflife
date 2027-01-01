import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it } from 'vitest'
import { AuthProvider, useAuth } from '../auth/AuthContext'
import { BooksProvider, useBooks } from '../books/BooksContext'
import { ReadingTestProvider, useReadingTest } from './ReadingTestContext'
import { aBook, aTest, aUser, deferred, fakeApi, json, page, signIn, type Call } from '../test/fakeApi'

function wrapper({ children }: { children: ReactNode }) {
  return (
    <AuthProvider>
      <BooksProvider>
        <ReadingTestProvider>{children}</ReadingTestProvider>
      </BooksProvider>
    </AuthProvider>
  )
}

const done = aTest({ status: 'SCORED', wordsPerMinute: 250 })

function backend(override: (call: Call) => Response | Promise<Response> | undefined = () => undefined) {
  return fakeApi((call) => {
    const special = override(call)
    if (special) return special
    if (call.path === '/api/users/me' && call.method === 'PUT') return json(aUser({ wordsPerMinute: null, ...call.body }))
    if (call.path === '/api/users/me') return json(aUser({ wordsPerMinute: null, dailyReadingMinutes: null }))
    if (call.path === '/api/shelves') return json(page([aBook()]))
    if (call.path === '/api/reading-tests') return json(page([aTest()]))
    if (call.path === '/api/reading-tests/t1/complete') return json(done)
    throw new Error(`unexpected ${call.method} ${call.path}`)
  })
}

async function render() {
  signIn('u1')
  const view = renderHook(() => ({ auth: useAuth(), books: useBooks(), tests: useReadingTest() }), { wrapper })
  await waitFor(() => expect(view.result.current.tests.activeTest).not.toBeNull())
  await waitFor(() => expect(view.result.current.books.loading).toBe(false))
  return view
}

describe('profile changes', () => {
  it('saving minutes updates the user without reloading books or tests', async () => {
    const api = backend()
    const { result } = await render()
    await act(() => result.current.auth.updateProfile({ dailyReadingMinutes: 45 }))
    expect(result.current.auth.user?.dailyReadingMinutes).toBe(45)
    expect(api.count('GET', '/api/shelves')).toBe(1)
    expect(api.count('GET', '/api/reading-tests')).toBe(1)
    expect(api.count('GET', '/api/users/me')).toBe(1)
  })

  it('completing a test updates the user without reloading anything', async () => {
    const api = backend()
    const { result } = await render()
    await act(() => result.current.tests.completeTest('t1', 60))
    expect(result.current.auth.user?.wordsPerMinute).toBe(250)
    expect(result.current.tests.latestTest?.id).toBe('t1')
    expect(result.current.tests.activeTest).toBeNull()
    expect(api.count('GET', '/api/shelves')).toBe(1)
    expect(api.count('GET', '/api/reading-tests')).toBe(1)
    expect(api.count('GET', '/api/users/me')).toBe(1)
  })

  it('ignores a profile response requested before a newer change', async () => {
    const stale = deferred()
    let gets = 0
    backend((c) => (c.method === 'GET' && c.path === '/api/users/me' && ++gets === 2 ? stale.promise : undefined))
    const { result } = await render()
    let refresh!: Promise<void>
    act(() => {
      refresh = result.current.auth.refreshProfile()
    })
    await act(() => result.current.auth.updateProfile({ dailyReadingMinutes: 45 }))
    await act(async () => {
      stale.resolve(json(aUser({ dailyReadingMinutes: 10 })))
      await refresh
    })
    expect(result.current.auth.user?.dailyReadingMinutes).toBe(45)
  })
})
