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
import { ApiError, tokenBelongsToAnother } from '../api/client'
import { useAuth } from '../auth/AuthContext'
import type {
  BookCreateRequest,
  BookImportItem,
  BookImportResult,
  BookReadingDatesRequest,
  BookResponse,
  BookScheduleRequest,
  BookUpdateRequest,
} from '../api/types'

const PAGE_SIZE = 100 // backend maximum
const PARALLEL_PAGES = 4 // leaves room for other requests, as browsers allow six at a time over HTTP/1.1
const MAX_LOAD_ATTEMPTS = 3
const REFRESH_INTERVAL_MS = 60_000

interface BooksContextValue {
  /** Every saved book, oldest first, so spines keep their place on the shelf. */
  books: BookResponse[]
  loading: boolean
  error: string | null
  reload: () => Promise<void>
  addBook: (request: BookCreateRequest) => Promise<BookResponse>
  /** Adds up to 200 books in one request, and says for each what became of it. */
  importBooks: (books: BookImportItem[]) => Promise<BookImportResult[]>
  updateBook: (id: string, update: BookUpdateRequest) => Promise<BookResponse>
  clearRating: (id: string) => Promise<BookResponse>
  /** Looks the page count up on Google Books. It stays null when nothing was found. */
  lookUpPageCount: (id: string) => Promise<BookResponse>
  /** Sets the planned dates, and leaves the actual ones alone. */
  scheduleBook: (id: string, dates: BookScheduleRequest) => Promise<BookResponse>
  /** Clears the planned dates only. */
  unscheduleBook: (id: string) => Promise<BookResponse>
  /** Sets the actual dates, and leaves the planned ones alone. */
  setReadingDates: (id: string, dates: BookReadingDatesRequest) => Promise<BookResponse>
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

/** One pass over every page. It is complete when no book was missed or changed place meanwhile. */
async function fetchPages(): Promise<{ books: Map<string, BookResponse>; total: number; complete: boolean }> {
  const pages = [await booksApi.getAllShelves(0, PAGE_SIZE)]
  const { totalPages, totalElements: total } = pages[0]
  while (pages.length < totalPages) {
    const count = Math.min(PARALLEL_PAGES, totalPages - pages.length)
    const next = Array.from({ length: count }, (_, i) => booksApi.getAllShelves(pages.length + i, PAGE_SIZE))
    pages.push(...(await Promise.all(next)))
  }
  const books = new Map(pages.flatMap((page) => page.content).map((book) => [book.id, book]))
  return { books, total, complete: books.size === total && pages.every((page) => page.totalElements === total) }
}

/** Null when some books are still missing after a second pass. */
async function fetchAllBooks(): Promise<BookResponse[] | null> {
  const first = await fetchPages()
  if (first.complete) return [...first.books.values()].sort(oldestFirst)
  const second = await fetchPages()
  if (second.complete) return [...second.books.values()].sort(oldestFirst)
  // Without a fixed order, each pass can skip books that the other one has.
  const both = new Map([...first.books, ...second.books])
  return both.size === second.total ? [...both.values()].sort(oldestFirst) : null
}

function oldestFirst(a: BookResponse, b: BookResponse): number {
  return (a.createdAt ?? '').localeCompare(b.createdAt ?? '') || a.id.localeCompare(b.id)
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
  // The latest save for each book. Overlapping ones could reach the backend, or be answered,
  // in another order than the user made them.
  const queues = useRef(new Map<string, Promise<unknown>>())

  useLayoutEffect(() => {
    activeUserId.current = userId
  }, [userId])

  const load = useCallback(
    async (quiet: boolean) => {
      if (!userId) return
      lastLoadAt.current = Date.now()
      try {
        let loaded: BookResponse[] | null
        let changesBefore: number
        let attempts = 0
        do {
          if (attempts === MAX_LOAD_ATTEMPTS) throw new Error('The books kept changing while they loaded')
          attempts += 1
          changesBefore = changeCount.current
          loaded = await fetchAllBooks()
          if (activeUserId.current !== userId) return
        } while (changesBefore !== changeCount.current)
        if (!loaded) throw new Error('Some books are missing from the list')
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
      importBooks: (items: BookImportItem[]) =>
        mutate(
          async () => (await booksApi.importBooks(items)).results,
          (results) => {
            const created = results.flatMap((result) => result.book ?? [])
            const createdIds = new Set(created.map((b) => b.id))
            // Sorted, as imported books keep the date they were first added elsewhere.
            setBooks((prev) => [...prev.filter((b) => !createdIds.has(b.id)), ...created].sort(oldestFirst))
          },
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
      clearRating: (id: string) => enqueue(id, () => booksApi.clearRating(id), replace),
      lookUpPageCount: (id: string) => enqueue(id, () => booksApi.lookUpPageCount(id), replace),
      scheduleBook: (id: string, dates: BookScheduleRequest) =>
        enqueue(id, () => booksApi.scheduleBook(id, dates), replace),
      unscheduleBook: (id: string) => enqueue(id, () => booksApi.unscheduleBook(id), replace),
      setReadingDates: (id: string, dates: BookReadingDatesRequest) =>
        enqueue(id, () => booksApi.setReadingDates(id, dates), replace),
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
