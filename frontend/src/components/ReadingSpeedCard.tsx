import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { ApiError } from '../api/client'
import type { BookResponse } from '../api/types'
import { useAuth } from '../auth/AuthContext'
import { useBooks } from '../books/BooksContext'
import { daysLeft, describeDays, parseDailyMinutes, readingDays, type ReadingPace } from '../lib/readingEstimate'
import { useReadingTest } from '../reading/ReadingTestContext'
import './reading-speed.css'

/** The reading test's place in the Library: an invitation before it, a slim summary after it. */
export function ReadingSpeedCard() {
  const { user } = useAuth()
  const { activeTest, loading, error, reload } = useReadingTest()
  const { books } = useBooks()
  const [retrying, setRetrying] = useState(false)
  const speed = user?.wordsPerMinute
  const minutes = user?.dailyReadingMinutes

  // The form goes away once the minutes are saved. Keep the focus here, next to the result.
  const sectionRef = useRef<HTMLElement>(null)
  const hadFocus = useRef(false)
  useEffect(() => {
    if (hadFocus.current && document.activeElement === document.body) {
      sectionRef.current?.focus({ preventScroll: true })
    }
  }, [minutes])

  async function handleRetry() {
    setRetrying(true)
    await reload()
    setRetrying(false)
  }

  // Holds the space, so the bookcase doesn't jump when the result arrives.
  if (loading) return <div className="speed-card" aria-hidden="true" />

  if (!speed && !activeTest && error) {
    return (
      <section className="speed-card" aria-label="Reading speed">
        <p className="speed-card-facts muted" role="alert">
          {error}
        </p>
        <button type="button" className="btn btn-secondary btn-sm" onClick={handleRetry} disabled={retrying}>
          {retrying ? 'Trying…' : 'Try again'}
        </button>
      </section>
    )
  }

  if (!speed) {
    return (
      <section className="speed-card speed-card-invite" aria-labelledby="speed-card-title">
        <div className="speed-card-text">
          <h2 id="speed-card-title">{activeTest ? 'Finish your reading test' : 'How long will your books take you?'}</h2>
          <p>
            {activeTest
              ? 'You left before the end. Read the passage again from the top, it takes about a minute.'
              : 'Take the one-minute reading test and get a time estimate for every book in your library.'}
          </p>
        </div>
        <Link to="/reading-test" className="btn btn-lg">
          {activeTest ? 'Finish the test' : 'Start the test'}
        </Link>
      </section>
    )
  }

  const current = books.find((b) => b.shelf === 'reading' && readingDays(b.pageCount, user) !== null)

  return (
    <section
      className={`speed-card${minutes ? ' speed-card-planned' : ''}`}
      aria-label="Reading speed"
      ref={sectionRef}
      tabIndex={-1}
      onFocus={() => {
        hadFocus.current = true
      }}
      onBlur={(e) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) hadFocus.current = false
      }}
    >
      <p className="speed-card-speed">
        <strong>{Math.round(speed)}</strong> wpm
      </p>
      {minutes ? (
        <p className="speed-card-facts">
          <Link to="/reading-test" className="speed-link">
            {minutes} min a day
          </Link>
          {current && (
            <span className="speed-card-book">
              <span className="speed-card-book-title">{current.title}</span>
              <span className="speed-card-book-days">{describeTimeLeft(current, user)}</span>
            </span>
          )}
        </p>
      ) : (
        <DailyMinutesForm label="Minutes you read a day" />
      )}
      <Link to="/reading-test?retake=1" className="btn btn-secondary btn-sm speed-card-retake">
        {activeTest ? 'Finish retake' : 'Retake'}
      </Link>
    </section>
  )
}

/** From the current page on, or for the whole book when that page is unknown. */
function describeTimeLeft(book: BookResponse, pace: ReadingPace | null): string {
  const left = daysLeft(book, pace)
  if (left === 0) return 'last page reached'
  if (left !== null) return `about ${describeDays(left)} left`
  return `about ${describeDays(readingDays(book.pageCount, pace) ?? 0)}`
}

/** Saves the minutes per day to the profile. Also used in the book panel and on the results page. */
export function DailyMinutesForm({ label }: { label: string }) {
  const { user, updateProfile } = useAuth()
  const [draft, setDraft] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const id = useId()

  const value = draft ?? String(user?.dailyReadingMinutes ?? '')

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setSaved(false)
    const minutes = parseDailyMinutes(value)
    if (minutes === null) {
      setError('Enter a whole number of minutes, from 1 to 1440.')
      return
    }
    setError(null)
    setSaving(true)
    try {
      await updateProfile({ dailyReadingMinutes: minutes })
      // Anything typed since the save began is newer, so it stays.
      setDraft((current) => (current === value ? null : current))
      setSaved(true)
    } catch (err) {
      setError(err instanceof ApiError && err.message ? err.message : 'Could not save that. Please try again.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <form className="minutes-form" onSubmit={handleSubmit} noValidate>
      <label htmlFor={id}>{label}</label>
      <span className="minutes-form-controls">
        <input
          id={id}
          type="number"
          inputMode="numeric"
          min={1}
          max={1440}
          placeholder="30"
          aria-invalid={error !== null}
          aria-describedby={error ? `${id}-error` : undefined}
          value={value}
          onChange={(e) => {
            setDraft(e.target.value)
            setSaved(false)
            setError(null)
          }}
        />
        <button type="submit" className="btn btn-sm" disabled={saving}>
          {saving ? 'Saving…' : 'Save minutes'}
        </button>
      </span>
      {/* Seen only where the form stays on screen, as on the results page. */}
      {saved && draft === null && (
        <p className="success" role="status">
          Saved.
        </p>
      )}
      {error && (
        <p className="error" id={`${id}-error`} role="alert">
          {error}
        </p>
      )}
    </form>
  )
}
