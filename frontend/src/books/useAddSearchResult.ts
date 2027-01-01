import { useCallback, useRef, useState } from 'react'
import { ApiError } from '../api/client'
import type { BookResponse, BookSearchResult, Shelf } from '../api/types'
import { useBooks } from './BooksContext'

export function compactIsbn(text: string): string {
  return text.replace(/[\s-]/g, '').toUpperCase()
}

export function resultKey(result: BookSearchResult): string {
  return result.googleBookId ?? result.isbn ?? `${result.title}|${result.authors?.join('|') ?? ''}`
}

function isSameBook(book: BookResponse, result: BookSearchResult): boolean {
  if (result.googleBookId && book.googleBookId === result.googleBookId) return true
  if (result.isbn && book.isbn) return compactIsbn(book.isbn) === compactIsbn(result.isbn)
  // Nothing to identify the result by, so fall back to an exact title and author match.
  return (
    !result.googleBookId &&
    !result.isbn &&
    book.title === result.title &&
    (book.authors ?? []).join('|') === (result.authors ?? []).join('|')
  )
}

/** Adding search results to the library, shared by the nav search and the search page. */
export function useAddSearchResult() {
  const { books, loading, addBook } = useBooks()
  const [pending, setPending] = useState<ReadonlySet<string>>(new Set())
  const [addError, setAddError] = useState<string | null>(null)
  // Updated synchronously, so a double click cannot slip in before the re-render.
  const inFlight = useRef(new Set<string>())

  const clearAddError = useCallback(() => setAddError(null), [])

  async function add(result: BookSearchResult, shelf: Shelf) {
    const key = resultKey(result)
    if (loading || inFlight.current.has(key)) return
    inFlight.current.add(key)
    setPending(new Set(inFlight.current))
    setAddError(null)
    try {
      await addBook({
        googleBookId: result.googleBookId ?? undefined,
        isbn: result.isbn ?? undefined,
        title: result.title,
        authors: result.authors ?? undefined,
        coverImageUrl: result.coverImageUrl ?? undefined,
        pageCount: result.pageCount ?? undefined,
        shelf,
      })
    } catch (err) {
      // Names the book, as the message can appear after the user has moved on.
      const reason = err instanceof ApiError ? err.message : 'Please try again.'
      setAddError(`Could not add “${result.title}”. ${reason}`)
    } finally {
      inFlight.current.delete(key)
      setPending(new Set(inFlight.current))
    }
  }

  return {
    add,
    addError,
    clearAddError,
    /** False until the library has loaded, since ownership is unknown before then. */
    ready: !loading,
    isOwned: (result: BookSearchResult) => books.some((book) => isSameBook(book, result)),
    isPending: (result: BookSearchResult) => pending.has(resultKey(result)),
  }
}
