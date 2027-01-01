import { useEffect, useRef, useState } from 'react'
import { ApiError, getAccessToken, tokenBelongsToAnother } from '../api/client'
import type { BookImportItem } from '../api/types'
import { useAuth } from '../auth/AuthContext'
import { useBooks } from './BooksContext'

/** The most the backend takes in one request. */
const BATCH_SIZE = 200
/** Proxies often refuse a request body over 1 MB. */
const BATCH_BYTES = 900_000

export interface BookImport {
  status: 'running' | 'failed' | 'finished'
  items: BookImportItem[]
  /** How many of the items the backend has answered for. */
  done: number
  added: number
  /** Titles of books that were in the library already, or are in the file twice. */
  duplicates: string[]
  /** How many of the duplicates a request without an answer may have added just before. */
  uncertain: number
  /** How many of the items after `done` were sent without getting an answer, so they may have been added. */
  unconfirmed: number
  rejected: Array<{ title: string; reason: string }>
  /** Why it stopped partway. */
  error: string | null
  /** False when it would add to the library of another user. */
  canContinue: boolean
}

/** The books from `from` on that fit in one request. Always at least one. */
function nextBatch(items: BookImportItem[], from: number): BookImportItem[] {
  const encoder = new TextEncoder()
  let bytes = encoder.encode(JSON.stringify({ books: [] })).length
  let end = from
  while (end < items.length && end - from < BATCH_SIZE) {
    bytes += encoder.encode(JSON.stringify(items[end])).length + 1 // and a comma
    if (bytes > BATCH_BYTES && end > from) break
    end += 1
  }
  return items.slice(from, end)
}

/** Whether the books in a failed request may have been added all the same. */
function mayHaveBeenAdded(err: unknown): boolean {
  if (!(err instanceof ApiError)) return true // no answer, or one that was cut off
  // ShelfLife answers 503 before it does anything. A proxy may do so at any time, without a code.
  return err.status >= 500 && !(err.status === 503 && err.code !== 'UNKNOWN')
}

function failureMessage(err: unknown): string {
  if (!(err instanceof ApiError)) return 'We could not reach ShelfLife. Check your connection, then continue.'
  if (err.status === 429) return 'You have imported a lot of books in a short time. Wait a moment, then continue.'
  if (err.status === 409 && err.code !== 'BOOK_ALREADY_ON_SHELF') {
    return 'Another import to your library is still running. Wait a moment, then continue.'
  }
  return err.message || 'Something went wrong. Wait a moment, then continue.'
}

/**
 * Imports books in batches, one after another. Stops when the component goes away or the user
 * changes. Use it in a component with the user as its key, as the progress belongs to one user.
 */
export function useBookImport() {
  const { importBooks, reload } = useBooks()
  const userId = useAuth().user?.id ?? null
  const [progress, setProgress] = useState<BookImport | null>(null)
  const running = useRef(false)
  const gone = useRef(false)

  useEffect(() => {
    gone.current = false
    return () => {
      gone.current = true
    }
  }, [])

  /** A request that failed may still have added its books, so get them from the backend. */
  function reloadOwnBooks() {
    if (userId && getAccessToken() && !tokenBelongsToAnother(userId)) void reload()
  }

  async function run(from: BookImport) {
    if (running.current) return
    running.current = true
    const resumed = from.status === 'failed'
    let current: BookImport = { ...from, status: 'running', error: null }
    setProgress(current)

    while (current.done < current.items.length) {
      const batch = nextBatch(current.items, current.done)
      // Nothing is sent when the user who started this is no longer the one signed in.
      const sent = userId !== null && !tokenBelongsToAnother(userId)
      let next: BookImport
      try {
        const results = new Map((await importBooks(batch)).map((result) => [result.index, result]))
        next = {
          ...current,
          done: current.done + batch.length,
          duplicates: [...current.duplicates],
          rejected: [...current.rejected],
          unconfirmed: 0,
        }
        batch.forEach(({ title }, index) => {
          const result = results.get(index)
          if (result?.status === 'CREATED') next.added += 1
          else if (result?.status === 'DUPLICATE') {
            next.duplicates.push(title)
            if (index < current.unconfirmed) next.uncertain += 1
          } else next.rejected.push({ title, reason: result?.message ?? 'It could not be added.' })
        })
      } catch (err) {
        running.current = false
        const lost = sent && mayHaveBeenAdded(err)
        // Also when the user has left this page, as the library is still there.
        if (lost) reloadOwnBooks()
        if (gone.current) return
        const switched = userId !== null && tokenBelongsToAnother(userId)
        const error = switched
          ? 'Someone else has logged in to ShelfLife in this browser, so the import has stopped.'
          : failureMessage(err)
        // A refusal says nothing about an earlier attempt that got no answer.
        const unconfirmed = lost ? batch.length : current.unconfirmed
        setProgress({ ...current, status: 'failed', error, unconfirmed, canContinue: !switched })
        return
      }
      if (gone.current) {
        running.current = false
        return
      }
      current = next
      setProgress(current)
    }

    running.current = false
    setProgress({ ...current, status: 'finished' })
    if (resumed) reloadOwnBooks()
  }

  return {
    progress,
    /** Whether books are being sent at this very moment, for use outside rendering. */
    isRunning: () => running.current,
    start: (items: BookImportItem[]) =>
      run({
        status: 'running',
        items,
        done: 0,
        added: 0,
        duplicates: [],
        uncertain: 0,
        unconfirmed: 0,
        rejected: [],
        error: null,
        canContinue: true,
      }),
    resume: () => (progress?.status === 'failed' && progress.canContinue ? run(progress) : undefined),
    /** Ends one that stopped partway, and leaves the rest of the books out. */
    giveUp: () => {
      // The load after the failure may have failed as well.
      if (progress && progress.unconfirmed > 0) reloadOwnBooks()
      setProgress((prev) => prev && { ...prev, status: 'finished' })
    },
    reset: () => setProgress(null),
  }
}
