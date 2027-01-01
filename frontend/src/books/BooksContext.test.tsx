import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { AuthProvider, useAuth } from '../auth/AuthContext'
import { BooksProvider, useBooks, useNotesDrafts } from './BooksContext'
import type { BookResponse } from '../api/types'
import { aBook, aUser, deferred, fakeApi, json, page, signIn, token, tokens, type Call } from '../test/fakeApi'

function wrapper({ children }: { children: ReactNode }) {
  return (
    <AuthProvider>
      <BooksProvider>{children}</BooksProvider>
    </AuthProvider>
  )
}

const userOf = (call: Call) => (call.token === token('u2') ? 'u2' : 'u1')
const booksOf = (id: string) =>
  id === 'u1' ? [aBook(), aBook({ id: 'b2', title: 'Second' })] : [aBook({ id: 'c1', userId: 'u2', title: 'Theirs' })]

/** Serves profiles and shelves; `override` may take over any request. */
function backend(override: (call: Call) => Response | Promise<Response> | undefined = () => undefined) {
  return fakeApi((call) => {
    const special = override(call)
    if (special) return special
    if (call.path === '/api/users/me') return json(aUser({ id: userOf(call) }))
    if (call.path === '/api/shelves') return json(page(booksOf(userOf(call))))
    if (call.path === '/api/auth/login') return json(tokens('u2'))
    if (call.path === '/api/auth/logout') return json(null, 204)
    if (call.method === 'PUT') return json(aBook({ id: call.path.split('/')[3], ...call.body }))
    throw new Error(`unexpected ${call.method} ${call.path}`)
  })
}

async function render() {
  signIn('u1')
  const view = renderHook(() => ({ auth: useAuth(), books: useBooks(), notes: useNotesDrafts() }), { wrapper })
  await waitFor(() => expect(view.result.current.books.books).toHaveLength(2))
  return view
}

const puts = (calls: Call[]) => calls.filter((c) => c.method === 'PUT')

describe('BooksContext', () => {
  it('runs saves to one book in order, but does not hold up other books', async () => {
    const first = deferred()
    const api = backend((c) => (c.method === 'PUT' && c.body.rating === 1 ? first.promise : undefined))
    const { result } = await render()
    let saves!: Promise<unknown>
    act(() => {
      saves = Promise.all([
        result.current.books.updateBook('b1', { rating: 1 }),
        result.current.books.updateBook('b1', { rating: 2 }),
      ])
    })
    await act(() => result.current.books.updateBook('b2', { rating: 5 }))
    expect(puts(api.calls).map((c) => c.body.rating)).toEqual([1, 5])
    await act(async () => {
      first.resolve(json(aBook({ rating: 1 })))
      await saves
    })
    expect(puts(api.calls).map((c) => c.body.rating)).toEqual([1, 5, 2])
    expect(result.current.books.books[0].rating).toBe(2)
  })

  it('clears a rating after the earlier saves for the same book', async () => {
    const slow = deferred()
    const api = backend((c) => {
      if (c.method === 'PUT') return slow.promise
      return c.method === 'DELETE' ? json(aBook({ notes: 'mine', rating: null })) : undefined
    })
    const { result } = await render()
    let saves!: Promise<unknown>
    act(() => {
      saves = Promise.all([
        result.current.books.updateBook('b1', { rating: 4 }),
        result.current.books.clearRating('b1'),
      ])
    })
    await waitFor(() => expect(puts(api.calls)).toHaveLength(1))
    expect(api.count('DELETE', '/api/books/b1/rating')).toBe(0)
    await act(async () => {
      slow.resolve(json(aBook({ rating: 4 })))
      await saves
    })
    expect(api.count('DELETE', '/api/books/b1/rating')).toBe(1)
    expect(result.current.books.books[0]).toMatchObject({ rating: null, notes: 'mine' })
  })

  it('sends every change of dates through the same queue', async () => {
    const slow = deferred()
    const api = backend((c) => {
      if (c.body?.currentPage) return slow.promise
      return c.method === 'DELETE' ? json(aBook()) : undefined
    })
    const { result } = await render()
    const { books } = result.current
    let saves!: Promise<unknown>
    act(() => {
      saves = Promise.all([
        books.updateBook('b1', { currentPage: 9 }),
        books.scheduleBook('b1', { plannedStart: '2027-01-01', plannedFinish: null }),
        books.setReadingDates('b1', { startedAt: null, finishedAt: '2027-01-02' }),
        books.unscheduleBook('b1'),
      ])
    })
    await waitFor(() => expect(puts(api.calls)).toHaveLength(1))
    await act(async () => {
      slow.resolve(json(aBook({ currentPage: 9 })))
      await saves
    })
    expect(api.calls.slice(-4).map((c) => [c.method, c.path, c.body])).toEqual([
      ['PUT', '/api/books/b1', { currentPage: 9 }],
      ['PUT', '/api/books/b1/schedule', { plannedStart: '2027-01-01', plannedFinish: null }],
      ['PUT', '/api/books/b1/reading-dates', { startedAt: null, finishedAt: '2027-01-02' }],
      ['DELETE', '/api/books/b1/schedule', undefined],
    ])
  })

  it('carries on after a failed save', async () => {
    backend((c) => (c.body?.rating === 1 ? json({ code: 'X', message: 'boom' }, 500) : undefined))
    const { result } = await render()
    await act(async () => {
      const failed = result.current.books.updateBook('b1', { rating: 1 })
      const next = result.current.books.updateBook('b1', { rating: 2 })
      await expect(failed).rejects.toThrow('boom')
      await next
    })
    expect(result.current.books.books[0].rating).toBe(2)
  })

  it('ignores a save that finishes after the user changed, and sends nothing queued behind it', async () => {
    const slow = deferred()
    const api = backend((c) => (c.method === 'PUT' ? slow.promise : undefined))
    const { result } = await render()
    let first!: Promise<unknown>, queued!: Promise<unknown>
    act(() => {
      first = result.current.books.updateBook('b1', { notes: 'mine' })
      queued = result.current.books.updateBook('b1', { rating: 3 })
      queued.catch(() => {})
    })
    await waitFor(() => expect(puts(api.calls)).toHaveLength(1))
    await act(() => result.current.auth.login('u2@example.test', 'x'))
    await waitFor(() => expect(result.current.books.books.map((b) => b.id)).toEqual(['c1']))
    await act(async () => {
      slow.resolve(json(aBook({ notes: 'mine' })))
      await first
      await expect(queued).rejects.toThrow('user changed')
    })
    expect(result.current.books.books.map((b) => b.id)).toEqual(['c1'])
    expect(puts(api.calls)).toHaveLength(1)
  })

  it('ignores a shelf load for a previous user that arrives late', async () => {
    const slow = deferred()
    backend((c) => (c.path === '/api/shelves' && userOf(c) === 'u1' ? slow.promise : undefined))
    signIn('u1')
    const { result } = renderHook(() => ({ auth: useAuth(), books: useBooks() }), { wrapper })
    await waitFor(() => expect(result.current.auth.user?.id).toBe('u1'))
    await act(() => result.current.auth.login('u2@example.test', 'x'))
    await waitFor(() => expect(result.current.books.books.map((b) => b.id)).toEqual(['c1']))
    await act(async () => slow.resolve(json(page(booksOf('u1')))))
    expect(result.current.books.books.map((b) => b.id)).toEqual(['c1'])
  })

  it('does not let a load that started before a save overwrite it', async () => {
    const stale = deferred()
    let loads = 0
    const api = backend((c) => {
      if (c.path !== '/api/shelves') return undefined
      loads += 1
      if (loads === 2) return stale.promise
      return loads === 3 ? json(page([aBook({ rating: 4 }), aBook({ id: 'b2' })])) : undefined
    })
    const { result } = await render()
    let reload!: Promise<void>
    act(() => {
      reload = result.current.books.reload()
    })
    await act(() => result.current.books.updateBook('b1', { rating: 4 }))
    await act(async () => {
      stale.resolve(json(page(booksOf('u1'))))
      await reload
    })
    expect(result.current.books.books[0].rating).toBe(4)
    expect(api.count('GET', '/api/shelves')).toBe(3)
  })

  it('keeps notes typed while a save was running, and drops the draft otherwise', async () => {
    const slow = deferred()
    backend((c) => (c.body?.notes === 'one' ? slow.promise : undefined))
    const { result } = await render()
    let save!: Promise<unknown>
    act(() => {
      result.current.notes.setDraft('b1', 'one')
      save = result.current.books.updateBook('b1', { notes: 'one' })
    })
    act(() => result.current.notes.setDraft('b1', 'one two'))
    await act(async () => {
      slow.resolve(json(aBook({ notes: 'one' })))
      await save
    })
    expect(result.current.notes.drafts.b1).toBe('one two')
    await act(() => result.current.books.updateBook('b1', { notes: 'one two' }))
    expect(result.current.notes.drafts.b1).toBeUndefined()
  })

  it('adds imported books in order of age, and ignores them after the user changed', async () => {
    const slow = deferred()
    const results = (ids: string[]) =>
      json({
        results: [
          ...ids.map((id, index) => ({
            index, status: 'CREATED', message: null, book: aBook({ id, createdAt: '2020-01-01T00:00:00Z' }),
          })),
          { index: ids.length, status: 'DUPLICATE', message: null, book: null },
        ],
      })
    const api = backend((c) => {
      if (c.path !== '/api/books/import') return undefined
      return c.body.books[0].title === 'slow' ? slow.promise : results(['i1', 'i2'])
    })
    const { result } = await render()
    const item = { title: 'x', shelf: 'finished' as const }
    await act(() => result.current.books.importBooks([item, item, item]))
    expect(result.current.books.books.map((b) => b.id)).toEqual(['i1', 'i2', 'b1', 'b2'])

    const { importBooks } = result.current.books
    let late!: Promise<unknown>
    act(() => {
      late = importBooks([{ title: 'slow', shelf: 'finished' }])
    })
    await act(() => result.current.auth.login('u2@example.test', 'x'))
    await waitFor(() => expect(result.current.books.books.map((b) => b.id)).toEqual(['c1']))
    await act(async () => {
      slow.resolve(results(['i3']))
      await late
      await expect(importBooks([item])).rejects.toThrow('user changed')
    })
    expect(result.current.books.books.map((b) => b.id)).toEqual(['c1'])
    expect(api.count('POST', '/api/books/import')).toBe(2)
  })
})

describe('a library of several pages', () => {
  const library = Array.from({ length: 1050 }, (_, i) =>
    aBook({ id: `b${String(i).padStart(4, '0')}`, createdAt: new Date(Date.UTC(2020, 0, 1) + i * 1000).toISOString() }),
  )
  const ids = (books: BookResponse[]) => books.map((b) => b.id)

  /** `list` gives the books in the order the backend has them for the nth request, from 0. */
  function open(list: (request: number) => BookResponse[], gate: () => Promise<unknown> = async () => {}) {
    const requested: number[] = []
    vi.stubGlobal('fetch', async (url: string) => {
      const { pathname, searchParams } = new URL(url)
      if (pathname !== '/api/shelves') return json(aUser())
      const number = Number(searchParams.get('page'))
      const size = Number(searchParams.get('size'))
      const books = list(requested.length)
      requested.push(number)
      if (number > 0) await gate()
      const content = books.slice(number * size, (number + 1) * size)
      return json({ content, page: number, size, totalElements: books.length, totalPages: Math.ceil(books.length / size) })
    })
    signIn('u1')
    const { result } = renderHook(() => useBooks(), { wrapper })
    return { requested, result }
  }

  it('loads the first page, then the others a few at a time', async () => {
    const gates: Array<() => void> = []
    const { requested, result } = open(
      () => library,
      () => new Promise<void>((resolve) => gates.push(resolve)),
    )
    for (const count of [5, 9, 11]) {
      await waitFor(() => expect(requested).toHaveLength(count))
      await act(async () => gates.splice(0).forEach((open) => open()))
    }
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(requested).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
    expect(ids(result.current.books)).toEqual(ids(library))
  })

  it('reads it again when a book was removed elsewhere meanwhile', async () => {
    const after = library.slice(1)
    const { requested, result } = open((request) => (request === 0 ? library : after))
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(requested).toHaveLength(22)
    expect(ids(result.current.books)).toEqual(ids(after))
  })

  it('puts two passes together when each of them skipped books', async () => {
    // Book 0 is on two pages instead of the book that belongs on the second.
    const skipping = (skipped: number) => library.map((book, i) => (i === skipped ? library[0] : book))
    const { result } = open((request) => skipping(request < 11 ? 150 : 250))
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.error).toBeNull()
    expect(ids(result.current.books)).toEqual(ids(library))
  })

  it('is an error when books are still missing after that', async () => {
    const { requested, result } = open(() => library.map((book, i) => (i === 150 ? library[0] : book)))
    await waitFor(() => expect(result.current.error).toBe('Could not load your shelves.'))
    expect(requested).toHaveLength(22)
    expect(result.current.books).toEqual([])
  })
})
