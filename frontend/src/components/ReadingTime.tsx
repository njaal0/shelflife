import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { ApiError } from '../api/client'
import type { BookResponse } from '../api/types'
import { useAuth } from '../auth/AuthContext'
import { useBooks } from '../books/BooksContext'
import { describeDays, describeHours, MAX_PAGE_COUNT, parsePageCount, readingDays, readingHours } from '../lib/readingEstimate'
import { useReadingTest } from '../reading/ReadingTestContext'
import { DailyMinutesForm } from './ReadingSpeedCard'

/** A book's page count and how long it takes the user, or what is still needed to work that out. */
export function ReadingTime({ book }: { book: BookResponse }) {
  const { user } = useAuth()
  const { activeTest, loading: testsLoading } = useReadingTest()
  const [editing, setEditing] = useState(false)
  const titleId = useId()

  const hours = readingHours(book.pageCount, user)
  const days = readingDays(book.pageCount, user)
  const showForm = editing || book.pageCount === null
  const needsSpeed = !user?.wordsPerMinute
  const needsMinutes = hours !== null && days === null

  // Each form goes away once its answer is saved. Keep the focus here, next to the result.
  const sectionRef = useRef<HTMLElement>(null)
  const hadFocus = useRef(false)
  useEffect(() => {
    if (hadFocus.current && document.activeElement === document.body) {
      sectionRef.current?.focus({ preventScroll: true })
    }
  }, [showForm, needsMinutes])

  return (
    <section
      className="panel-section"
      aria-labelledby={titleId}
      ref={sectionRef}
      tabIndex={-1}
      onFocus={() => {
        hadFocus.current = true
      }}
      onBlur={(e) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) hadFocus.current = false
      }}
    >
      <h3 id={titleId} className="nav-visually-hidden">
        Reading time
      </h3>
      {showForm ? (
        <PageCountForm book={book} onClose={() => setEditing(false)} />
      ) : (
        <p className="panel-pages">
          {book.pageCount} page{book.pageCount === 1 ? '' : 's'}
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            aria-label="Edit page count"
            onClick={() => setEditing(true)}
          >
            Edit
          </button>
        </p>
      )}
      {hours !== null && (
        <p className="muted">
          Takes you {describeHours(hours)}
          {days !== null && `, or ${describeDays(days)} at ${user?.dailyReadingMinutes} min a day`}.
        </p>
      )}
      {needsMinutes && <DailyMinutesForm label="Minutes you read a day" />}
      {needsSpeed && !testsLoading && (
        <p className="muted">
          <Link to="/reading-test">{activeTest ? 'Finish' : 'Take'} the reading test</Link> to see how long this book
          takes you.
        </p>
      )}
    </section>
  )
}

/** Adds the page count by hand or from Google Books, or corrects the one that is there. */
function PageCountForm({ book, onClose }: { book: BookResponse; onClose: () => void }) {
  const { updateBook, lookUpPageCount } = useBooks()
  const [draft, setDraft] = useState(String(book.pageCount ?? ''))
  const [busy, setBusy] = useState<'save' | 'lookup' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notFound, setNotFound] = useState(false)
  const id = useId()
  const missing = book.pageCount === null

  async function run(action: 'save' | 'lookup', send: () => Promise<BookResponse>) {
    setError(null)
    setNotFound(false)
    setBusy(action)
    try {
      const updated = await send()
      if (updated.pageCount === null) setNotFound(true)
      else onClose()
    } catch (err) {
      const fallback =
        action === 'save' ? 'Could not save that. Please try again.' : 'Could not look that up. Please try again.'
      setError(err instanceof ApiError && err.message ? err.message : fallback)
    } finally {
      setBusy(null)
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault()
    const pageCount = parsePageCount(draft)
    if (pageCount === null) {
      setNotFound(false)
      setError(`Enter a whole number of pages, from 1 to ${MAX_PAGE_COUNT}.`)
      return
    }
    void run('save', () => updateBook(book.id, { pageCount }))
  }

  return (
    <form className="panel-section" onSubmit={handleSubmit} noValidate>
      <label className="panel-field">
        Page count
        <input
          type="number"
          inputMode="numeric"
          min={1}
          max={MAX_PAGE_COUNT}
          autoFocus={!missing}
          aria-invalid={error !== null}
          aria-describedby={`${id}-${error ? 'error' : 'hint'}`}
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value)
            setError(null)
          }}
        />
      </label>
      {error ? (
        <p className="error" id={`${id}-error`} role="alert">
          {error}
        </p>
      ) : notFound ? (
        <p className="muted" id={`${id}-hint`} role="alert">
          Google Books has no page count for this book. You can type it in instead.
        </p>
      ) : (
        missing && (
          <p className="muted" id={`${id}-hint`}>
            Needed to estimate the reading time.
          </p>
        )
      )}
      <div className="panel-actions">
        <button type="submit" className="btn btn-sm" disabled={busy !== null || draft === ''}>
          {busy === 'save' ? 'Saving…' : 'Save pages'}
        </button>
        {missing && book.googleBookId && (
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={busy !== null}
            onClick={() => void run('lookup', () => lookUpPageCount(book.id))}
          >
            {busy === 'lookup' ? 'Looking…' : 'Look it up'}
          </button>
        )}
        {!missing && (
          <button type="button" className="btn btn-ghost btn-sm" disabled={busy !== null} onClick={onClose}>
            Cancel
          </button>
        )}
      </div>
    </form>
  )
}
