// A fetch-level stand-in for the backend, plus fixtures.
import { vi } from 'vitest'
import type { AuthResponse, BookResponse, ReadingTestResponse, UserResponse } from '../api/types'

export function token(userId: string, tag = 'a'): string {
  return `h.${btoa(JSON.stringify({ sub: userId, tag }))}.s`
}

export function tokens(userId: string, tag = 'a'): AuthResponse {
  return { accessToken: token(userId, tag), refreshToken: `r-${userId}-${tag}`, tokenType: 'Bearer', expiresInSeconds: 60 }
}

export function signIn(userId: string): void {
  localStorage.setItem('shelflife.accessToken', token(userId))
  localStorage.setItem('shelflife.refreshToken', `r-${userId}-a`)
}

export function aUser(over: Partial<UserResponse> = {}): UserResponse {
  return {
    id: 'u1', email: 'u1@example.test', displayName: 'One', createdAt: null, updatedAt: null, lastLoginAt: null,
    totalBooks: 0, wordsPerMinute: 300, dailyReadingMinutes: 30, ...over,
  }
}

export function aBook(over: Partial<BookResponse> = {}): BookResponse {
  return {
    id: 'b1', userId: 'u1', googleBookId: null, isbn: null, title: 'First', authors: null, coverImageUrl: null,
    pageCount: 600, shelf: 'reading', rating: null, notes: null, plannedStart: null,
    plannedFinish: null, currentPage: null, startedAt: null, finishedAt: null, createdAt: '2026-01-01T00:00:00Z', ...over,
  }
}

export function aTest(over: Partial<ReadingTestResponse> = {}): ReadingTestResponse {
  return {
    id: 't1', status: 'IN_PROGRESS', promptText: 'Words', promptWordCount: 300, sampleReadSeconds: null,
    wordsPerMinute: null, startedAt: null, submittedAt: null, createdAt: null, updatedAt: null, ...over,
  }
}

export function page<T>(content: T[]) {
  return { content, page: 0, size: 100, totalElements: content.length, totalPages: content.length ? 1 : 0 }
}

export interface Call {
  method: string
  path: string
  body: any
  token: string | null
}

export function json(body: unknown, status = 200): Response {
  return new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

export function deferred<T = Response>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((r) => (resolve = r))
  return { promise, resolve }
}

/** `handler` answers each request. Every call is recorded. */
export function fakeApi(handler: (call: Call) => Response | Promise<Response>) {
  const calls: Call[] = []
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    const { pathname } = new URL(url)
    const call: Call = {
      method: init.method ?? 'GET',
      path: pathname,
      body: init.body ? JSON.parse(init.body as string) : undefined,
      token: (init.headers as Record<string, string> | undefined)?.Authorization?.slice(7) ?? null,
    }
    calls.push(call)
    return handler(call)
  })
  const count = (method: string, path: string) => calls.filter((c) => c.method === method && c.path === path).length
  return { calls, count }
}
