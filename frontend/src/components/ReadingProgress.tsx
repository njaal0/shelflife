import { useId, useState, type FormEvent } from 'react'
import { ApiError } from '../api/client'
import type { BookResponse } from '../api/types'
import { useAuth } from '../auth/AuthContext'
import { useBooks } from '../books/BooksContext'
import {
  daysBehindPlan,
  daysLeft,
  describeDays,
  describePlanGap,
  MAX_PAGE_COUNT,
  pagesLeft,
  parseCurrentPage,
  type ReadingPace,
} from '../lib/readingEstimate'

/** Whether the saved page is beyond the end, which a lowered page count can cause. */
function isPastTheEnd({ currentPage, pageCount }: BookResponse): boolean {
  return currentPage !== null && pageCount !== null && currentPage > pageCount
}

/** What is left of a book, such as "About 6 days left, 2 days behind plan". */
function describeProgress(book: BookResponse, pace: ReadingPace | null): string | null {
  if (isPastTheEnd(book)) return 'This is past the last page. Correct the current page or the page count.'
  const pages = pagesLeft(book)
  if (pages === null) return null
  if (pages === 0) return 'You have reached the last page.'
  const days = daysLeft(book, pace)
  if (days === null) return `${pages} page${pages === 1 ? '' : 's'} left`
  const behind = daysBehindPlan(book, pace, new Date())
  return `About ${describeDays(days)} left${behind === null ? '' : `, ${describePlanGap(behind)}`}`
}

interface ReadingProgressProps {
  /** A book on the Reading shelf. */
  book: BookResponse
  /** Whether the book is being moved to Finished. */
  finishing: boolean
  onFinish: () => void
}

/** The page the user is on, and how that compares to the plan. */
export function ReadingProgress({ book, finishing, onFinish }: ReadingProgressProps) {
  const { updateBook } = useBooks()
  const { user } = useAuth()
  // Null until edited, so an untouched field follows the saved book.
  const [draft, setDraft] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const id = useId()

  const { pageCount } = book
  const savedPage = String(book.currentPage ?? '')
  const value = draft ?? savedPage
  const left = pagesLeft(book)

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    const currentPage = parseCurrentPage(value, pageCount)
    if (currentPage === null) {
      setError(
        pageCount
          ? `Enter a page from 0 to ${pageCount}, or correct the page count below.`
          : `Enter a page from 0 to ${MAX_PAGE_COUNT}.`,
      )
      return
    }
    setError(null)
    setSaving(true)
    try {
      await updateBook(book.id, { currentPage })
      // Anything typed since the save began is newer, so it stays.
      setDraft((current) => (current === value ? null : current))
    } catch (err) {
      setError(err instanceof ApiError && err.message ? err.message : 'Could not save that. Please try again.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="panel-section panel-progress" aria-label="Reading progress">
      <form className="panel-page-form" onSubmit={handleSubmit} noValidate>
        <label htmlFor={`${id}-page`}>Current page</label>
        <input
          id={`${id}-page`}
          type="number"
          inputMode="numeric"
          min={0}
          max={pageCount ?? MAX_PAGE_COUNT}
          aria-invalid={error !== null}
          aria-describedby={error ? `${id}-error` : pageCount ? `${id}-total` : undefined}
          value={value}
          onChange={(e) => {
            setDraft(e.target.value)
            setError(null)
          }}
        />
        {pageCount !== null && <span id={`${id}-total`}>of {pageCount}</span>}
        <button type="submit" className="btn btn-sm" disabled={saving || value === savedPage}>
          {saving ? 'Saving…' : 'Save'} <span className="nav-visually-hidden">page</span>
        </button>
      </form>
      {error && (
        <p className="error" id={`${id}-error`} role="alert">
          {error}
        </p>
      )}
      {pageCount !== null && left !== null && (
        <div
          className="progress-bar"
          role="progressbar"
          aria-label="Pages read"
          aria-valuemin={0}
          aria-valuemax={pageCount}
          aria-valuenow={pageCount - left}
          aria-valuetext={`${pageCount - left} of ${pageCount} pages`}
        >
          <div style={{ width: `${((pageCount - left) / pageCount) * 100}%` }} />
        </div>
      )}
      {/* Always there, so a screen reader announces what a new page changes. */}
      <p className="panel-progress-status" role="status">
        {describeProgress(book, user)}
      </p>
      {left === 0 && !isPastTheEnd(book) && (
        <div className="panel-actions">
          <button type="button" className="btn btn-secondary btn-sm" onClick={onFinish} disabled={finishing}>
            {finishing ? 'Moving…' : 'Move to Finished'}
          </button>
        </div>
      )}
    </section>
  )
}
