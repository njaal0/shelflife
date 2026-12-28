import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useLocation } from 'react-router-dom'
import * as booksApi from '../api/books'
import { ApiError } from '../api/client'
import type { BookSearchResult, Shelf } from '../api/types'
import { compactIsbn, resultKey, useAddSearchResult } from '../books/useAddSearchResult'
import { Icon } from './Icon'

const DEBOUNCE_MS = 350
const MIN_CHARS = 2
const MAX_RESULTS = 6
const ISBN_PATTERN = /^(\d{9}[\dX]|\d{13})$/i

const SHELF_OPTIONS: { value: Shelf; label: string }[] = [
  { value: 'want-to-read', label: 'Want to read' },
  { value: 'reading', label: 'Reading' },
  { value: 'finished', label: 'Finished' },
]

type SearchState =
  | { status: 'idle' | 'searching' }
  | { status: 'error'; message: string }
  | { status: 'done'; results: BookSearchResult[] }

export function NavSearch() {
  const [query, setQuery] = useState('')
  const [search, setSearch] = useState<SearchState>({ status: 'idle' })
  // Holds the location the dropdown was opened on, so any navigation closes it.
  const [openedAt, setOpenedAt] = useState<string | null>(null)
  const { add, addError, clearAddError, ready, isOwned, isPending } = useAddSearchResult()

  const location = useLocation()
  const rootRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const timer = useRef<number | undefined>(undefined)
  const latestRequest = useRef(0)
  const requestedText = useRef<string | null>(null)

  // Forget it on navigation, or going Back to that location would open the dropdown again.
  if (openedAt !== null && openedAt !== location.key) setOpenedAt(null)

  const open = openedAt === location.key && search.status !== 'idle'
  // A failed add must be seen even if the dropdown was closed in the meantime.
  const visible = open || addError !== null

  useEffect(() => () => window.clearTimeout(timer.current), [])

  const close = useCallback(() => {
    setOpenedAt(null)
    clearAddError()
  }, [clearAddError])

  useEffect(() => {
    if (!visible) return
    // While a modal sheet covers the dropdown, its clicks and keys are not meant for us.
    const isCovered = () => document.querySelector('dialog:modal') !== null
    function handlePointerDown(e: PointerEvent) {
      if (!isCovered() && !rootRef.current?.contains(e.target as Node)) close()
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key !== 'Escape' || isCovered()) return
      e.preventDefault() // keeps the browser from also clearing the search text
      // The dropdown can appear by itself to show an error, when focus is elsewhere.
      if (rootRef.current?.contains(document.activeElement)) inputRef.current?.focus()
      close()
    }
    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [visible, close])

  async function runSearch(text: string) {
    window.clearTimeout(timer.current)
    const request = ++latestRequest.current
    requestedText.current = text
    setSearch({ status: 'searching' })
    try {
      const isbn = compactIsbn(text)
      const results = await booksApi.searchBooks(ISBN_PATTERN.test(isbn) ? { isbn } : { title: text })
      if (request !== latestRequest.current) return
      setSearch({ status: 'done', results: results.filter((r) => r.title).slice(0, MAX_RESULTS) })
    } catch (err) {
      if (request !== latestRequest.current) return
      requestedText.current = null // lets Enter retry the same text
      setSearch({
        status: 'error',
        message: err instanceof ApiError ? err.message : 'Search is temporarily unavailable. Try again shortly.',
      })
    }
  }

  function handleChange(value: string) {
    setQuery(value)
    clearAddError()
    setOpenedAt(location.key)

    window.clearTimeout(timer.current)
    latestRequest.current += 1 // anything still in flight is now stale
    requestedText.current = null

    const text = value.trim()
    if (text.length < MIN_CHARS) {
      setSearch({ status: 'idle' })
      return
    }
    setSearch({ status: 'searching' })
    timer.current = window.setTimeout(() => void runSearch(text), DEBOUNCE_MS)
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault()
    const text = query.trim()
    if (text.length < MIN_CHARS) return
    setOpenedAt(location.key)
    if (requestedText.current !== text) void runSearch(text)
  }

  let announcement = ''
  if (open && search.status === 'searching') announcement = 'Searching'
  if (open && search.status === 'done') {
    const count = search.results.length
    announcement = count === 0 ? 'No results' : `${count} result${count === 1 ? '' : 's'}`
  }

  return (
    <div
      className="nav-search"
      ref={rootRef}
      onBlur={(e) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) close()
      }}
    >
      <form role="search" className="nav-search-form" onSubmit={handleSubmit}>
        <Icon name="search" size={16} />
        <input
          ref={inputRef}
          type="search"
          className="nav-search-input"
          aria-label="Search for a book to add, by title or ISBN"
          placeholder="Search to add a book"
          autoComplete="off"
          enterKeyHint="search"
          value={query}
          onChange={(e) => handleChange(e.target.value)}
          onFocus={() => setOpenedAt(location.key)}
          onClick={() => setOpenedAt(location.key)}
        />
      </form>
      <p className="nav-visually-hidden" role="status">
        {announcement}
      </p>

      {visible && (
        <div className="nav-search-panel">
          {addError && (
            <p className="error" role="alert">
              {addError}
            </p>
          )}
          {search.status === 'searching' && <p className="nav-search-message">Searching…</p>}
          {search.status === 'error' && (
            <p className="error" role="alert">
              {search.message}
            </p>
          )}
          {search.status === 'done' && search.results.length === 0 && (
            <p className="nav-search-message">No results. Try a different title.</p>
          )}
          {search.status === 'done' && search.results.length > 0 && (
            <ul className="nav-search-results">
              {search.results.map((result, index) => (
                <SearchResultRow
                  key={`${resultKey(result)}-${index}`}
                  result={result}
                  owned={isOwned(result)}
                  pending={isPending(result)}
                  ready={ready}
                  onAdd={(shelf) => void add(result, shelf)}
                />
              ))}
            </ul>
          )}
          <Link to="/search" className="nav-search-footer" onClick={close}>
            Search by author or ISBN
          </Link>
        </div>
      )}
    </div>
  )
}

interface SearchResultRowProps {
  result: BookSearchResult
  owned: boolean
  pending: boolean
  ready: boolean
  onAdd: (shelf: Shelf) => void
}

function SearchResultRow({ result, owned, pending, ready, onAdd }: SearchResultRowProps) {
  const [shelf, setShelf] = useState<Shelf>('want-to-read')
  const rowRef = useRef<HTMLLIElement>(null)
  const refocus = useRef(false)

  // The Add button is replaced once the book is owned; keep keyboard focus in the row.
  useEffect(() => {
    if (owned && refocus.current && document.activeElement === document.body) rowRef.current?.focus()
    refocus.current = false
  }, [owned])

  function handleAdd() {
    if (pending || !ready) return
    refocus.current = true
    onAdd(shelf)
  }

  return (
    <li className="nav-search-result" ref={rowRef} tabIndex={-1}>
      {result.coverImageUrl ? (
        <img src={result.coverImageUrl} alt="" className="nav-search-cover" />
      ) : (
        <div className="nav-search-cover nav-search-cover-letter" aria-hidden="true">
          {result.title.charAt(0).toUpperCase()}
        </div>
      )}
      <div className="nav-search-text">
        <p className="nav-search-title">{result.title}</p>
        {result.authors && <p className="nav-search-author">{result.authors.join(', ')}</p>}
      </div>
      {owned ? (
        <p className="nav-search-owned">
          <Icon name="check" size={14} />
          On your shelf
        </p>
      ) : (
        <div className="nav-search-add">
          <select
            className="nav-search-shelf"
            aria-label={`Shelf for ${result.title}`}
            value={shelf}
            onChange={(e) => setShelf(e.target.value as Shelf)}
          >
            {SHELF_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          {/* aria-disabled rather than disabled, so the button keeps focus while adding. */}
          <button
            type="button"
            className="btn btn-sm"
            aria-label={`${pending ? 'Adding' : 'Add'} ${result.title}`}
            aria-disabled={pending || !ready}
            onClick={handleAdd}
          >
            {pending ? 'Adding…' : 'Add'}
          </button>
        </div>
      )}
    </li>
  )
}
