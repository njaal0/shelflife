import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import * as booksApi from '../api/books'
import { ApiError, getAccessToken, tokenUserId } from '../api/client'
import { useAuth } from '../auth/AuthContext'
import type { BookCreateRequest, BookResponse, BookUpdateRequest } from '../api/types'

const PAGE_SIZE = 100 // backend maximum
const MAX_LOAD_ATTEMPTS = 3
const REFRESH_INTERVAL_MS = 60_000

interface BooksContextValue {
  /** Every saved book, oldest first, so spines keep their place on the shelf. */
  books: BookResponse[]
  loading: boolean
  error: string | null
  reload: () => Promise<void>
  addBook: (request: BookCreateRequest) => Promise<BookResponse>
  updateBook: (id: string, update: BookUpdateRequest) => Promise<BookResponse>
  unscheduleBook: (id: string) => Promise<BookResponse>
  removeBook: (id: string) => Promise<void>
}

const BooksContext = createContext<BooksContextValue | null>(null)

interface NotesDraftsValue {
  drafts: Readonly<Record<string, string>>
  /** Null discards the draft. */
  setDraft: (bookId: string, draft: string | null) => void
}

// Separate from BooksContext, so typing only re-renders the notes box and not every book.
const NotesDraftsContext = createContext<NotesDraftsValue | null>(null)

async function fetchAllBooks(): Promise<BookResponse[]> {
  const byId = new Map<string, BookResponse>()
  // Pages come back in no fixed order, so a book can be missed when there are several.
  // A second pass picks up what the first one skipped.
  for (let pass = 0; pass < 2; pass += 1) {
    let page = 0
    let totalPages = 1
    let totalBooks = 0
    while (page < totalPages) {
      const result = await booksApi.getAllShelves(page, PAGE_SIZE)
      result.content.forEach((book) => byId.set(book.id, book))
      totalPages = result.totalPages
      totalBooks = result.totalElements
      page += 1
    }
    if (page < 2 || byId.size >= totalBooks) break
  }
  return [...byId.values()].sort(
    (a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? '') || a.id.localeCompare(b.id),
  )
}

/**
 * Whether the stored access token was issued to someone else. That happens before `user`
 * changes here, while a new login completes or when another tab signs in.
 */
function tokenBelongsToAnother(userId: string): boolean {
  const tokenUser = tokenUserId(getAccessToken())
  return tokenUser !== null && tokenUser !== userId // if unreadable, the backend decides
}

function without(drafts: Readonly<Record<string, string>>, bookId: string): Record<string, string> {
  return Object.fromEntries(Object.entries(drafts).filter(([id]) => id !== bookId))
}

/** Shared by the Library and the nav search box. Follows the signed-in user. */
export function BooksProvider({ children }: { children: ReactNode }) {
  const [books, setBooks] = useState<BookResponse[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [drafts, setDrafts] = useState<Readonly<Record<string, string>>>({})

  const userId = useAuth().user?.id ?? null
  // Lets a slow response for a previous user be ignored after an account switch.
  const activeUserId = useRef<string | null>(null)
  // Counts successful changes, so a load can tell that its result is out of date.
  const changeCount = useRef(0)
  const lastLoadAt = useRef(0)
  // The latest save for each book. The backend saves whole books without locking, so
  // overlapping writes to the same one would lose data.
  const queues = useRef(new Map<string, Promise<unknown>>())

  useLayoutEffect(() => {
    activeUserId.current = userId
  }, [userId])

  const load = useCallback(
    async (quiet: boolean) => {
      if (!userId) return
      lastLoadAt.current = Date.now()
      try {
        let loaded: BookResponse[]
        let changesBefore: number
        let attempts = 0
        do {
          if (attempts === MAX_LOAD_ATTEMPTS) throw new Error('The books kept changing while they loaded')
          attempts += 1
          changesBefore = changeCount.current
          loaded = await fetchAllBooks()
          if (activeUserId.current !== userId) return
        } while (changesBefore !== changeCount.current)
        setBooks(loaded)
        setError(null)
        setLoading(false)
      } catch {
        if (quiet || activeUserId.current !== userId) return
        setError('Could not load your shelves.')
        setLoading(false)
      }
    },
    [userId],
  )

  const reload = useCallback(() => load(false), [load])

  useEffect(() => {
    setBooks([])
    setDrafts({})
    setError(null)
    setLoading(true)
    void reload()
  }, [userId, reload])

  // Pick up changes made on another device when the user comes back to this window.
  useEffect(() => {
    if (!userId) return
    function handleVisibilityChange() {
      if (document.visibilityState !== 'visible') return
      if (Date.now() - lastLoadAt.current < REFRESH_INTERVAL_MS || tokenBelongsToAnother(userId!)) return
      void load(true)
    }
    document.addEventListener('visibilitychange', handleVisibilityChange)
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange)
  }, [userId, load])

  const actions = useMemo(() => {
    /** Sends a change and applies its result, unless the user who made it is no longer signed in. */
    async function mutate<T>(send: () => Promise<T>, apply: (result: T) => void): Promise<T> {
      if (!userId || activeUserId.current !== userId || tokenBelongsToAnother(userId)) {
        throw new Error('The signed-in user changed before this was saved')
      }
      const result = await send()
      if (activeUserId.current === userId) {
        changeCount.current += 1
        apply(result)
      }
      return result
    }

    /** Runs after every earlier save for the same book, whether or not those succeeded. */
    function enqueue<T>(bookId: string, send: () => Promise<T>, apply: (result: T) => void): Promise<T> {
      const previous = queues.current.get(bookId) ?? Promise.resolve()
      const run = previous.catch(() => {}).then(() => mutate(send, apply))
      queues.current.set(bookId, run)
      return run
    }

    const replace = (updated: BookResponse) =>
      setBooks((prev) => prev.map((b) => (b.id === updated.id ? updated : b)))

    return {
      addBook: (request: BookCreateRequest) =>
        mutate(
          () => booksApi.createBook(request),
          (created) => setBooks((prev) => [...prev.filter((b) => b.id !== created.id), created]),
        ),
      updateBook: (id: string, update: BookUpdateRequest) =>
        enqueue(
          id,
          () => booksApi.updateBook(id, update),
          (updated) => {
            replace(updated)
            // Anything typed since this save started is newer, so it stays a draft.
            setDrafts((prev) => (prev[id] !== undefined && prev[id] === update.notes ? without(prev, id) : prev))
          },
        ),
      unscheduleBook: (id: string) => enqueue(id, () => booksApi.unscheduleBook(id), replace),
      removeBook: (id: string) =>
        enqueue(
          id,
          () =>
            booksApi.deleteBook(id).catch((err: unknown) => {
              // Already removed, for example on another device.
              if (!(err instanceof ApiError && err.status === 404)) throw err
            }),
          () => {
            setBooks((prev) => prev.filter((b) => b.id !== id))
            setDrafts((prev) => without(prev, id))
          },
        ),
    }
  }, [userId])

  const value = useMemo<BooksContextValue>(
    () => ({ books, loading, error, reload, ...actions }),
    [books, loading, error, reload, actions],
  )

  const notesDrafts = useMemo<NotesDraftsValue>(
    () => ({
      drafts,
      setDraft: (bookId, draft) =>
        setDrafts((prev) => (draft === null ? without(prev, bookId) : { ...prev, [bookId]: draft })),
    }),
    [drafts],
  )

  return (
    <BooksContext.Provider value={value}>
      <NotesDraftsContext.Provider value={notesDrafts}>{children}</NotesDraftsContext.Provider>
    </BooksContext.Provider>
  )
}

export function useBooks(): BooksContextValue {
  const context = useContext(BooksContext)
  if (!context) throw new Error('useBooks must be used within a BooksProvider')
  return context
}

/** Unsaved notes. Kept until they are saved, the book is removed or the user changes. */
export function useNotesDrafts(): NotesDraftsValue {
  const context = useContext(NotesDraftsContext)
  if (!context) throw new Error('useNotesDrafts must be used within a BooksProvider')
  return context
}
