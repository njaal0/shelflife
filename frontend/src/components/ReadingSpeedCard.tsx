import { useId, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { ApiError } from '../api/client'
import type { ReadingTestResponse } from '../api/types'
import { useBooks } from '../books/BooksContext'
import { dailyPlanDaysForBook, parseDailyMinutes } from '../lib/readingEstimate'
import { useReadingTest } from '../reading/ReadingTestContext'
import './reading-speed.css'

/** The reading test's place in the Library: an invitation before it, a slim summary after it. */
export function ReadingSpeedCard() {
  const { latestTest, activeTest, loading, error, reload } = useReadingTest()
  const { books } = useBooks()
  const [retrying, setRetrying] = useState(false)

  async function handleRetry() {
    setRetrying(true)
    await reload()
    setRetrying(false)
  }

  // Holds the space, so the bookcase doesn't jump when the result arrives.
  if (loading) return <div className="speed-card" aria-hidden="true" />

  if (!latestTest && !activeTest && error) {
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

  if (!latestTest) {
    return (
      <section className="speed-card speed-card-invite" aria-labelledby="speed-card-title">
        <div className="speed-card-text">
          <h2 id="speed-card-title">{activeTest ? 'Finish your reading test' : 'How long will your books take you?'}</h2>
          <p>
            {activeTest
              ? 'You left before the end. Read the passage again from the top, it takes about a minute.'
              : 'Take the one-minute reading test and get a time estimate for every book you pick.'}
          </p>
        </div>
        <Link to="/reading-test" className="btn btn-lg">
          {activeTest ? 'Finish the test' : 'Start the test'}
        </Link>
      </section>
    )
  }

  const planned = latestTest.status === 'SCORED' && latestTest.dailyReadingMinutes != null
  const current = books.find((b) => b.shelf === 'reading' && dailyPlanDaysForBook(latestTest, b.id) != null)
  const currentDays = current ? dailyPlanDaysForBook(latestTest, current.id) : null

  return (
    <section className={`speed-card${planned ? ' speed-card-planned' : ''}`} aria-label="Reading speed">
      <p className="speed-card-speed">
        <strong>{Math.round(latestTest.wordsPerMinute ?? 0)}</strong> wpm
      </p>
      {planned ? (
        <p className="speed-card-facts">
          <Link to="/reading-test" className="speed-link">
            {latestTest.dailyReadingMinutes} min a day
          </Link>
          {current && (
            <span className="speed-card-book">
              <span className="speed-card-book-title">{current.title}</span>
              <span className="speed-card-book-days">
                about {currentDays} day{currentDays === 1 ? '' : 's'}
              </span>
            </span>
          )}
        </p>
      ) : (
        <DailyMinutesForm key={latestTest.id} test={latestTest} label="Minutes you read a day" />
      )}
      <Link to="/reading-test?retake=1" className="btn btn-secondary btn-sm speed-card-retake">
        {activeTest ? 'Finish retake' : 'Retake'}
      </Link>
    </section>
  )
}

/** Turns a completed test into a daily plan. Also used on the results page. */
export function DailyMinutesForm({ test, label }: { test: ReadingTestResponse; label: string }) {
  const { applyDailyPlan, usualMinutes } = useReadingTest()
  const [draft, setDraft] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const id = useId()

  const value = draft ?? String(test.dailyReadingMinutes ?? usualMinutes ?? '')

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    const minutes = parseDailyMinutes(value)
    if (minutes === null) {
      setError('Enter a whole number of minutes, from 1 to 1440.')
      return
    }
    setError(null)
    setSaving(true)
    try {
      await applyDailyPlan(test.id, minutes)
      setDraft(null)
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
            setError(null)
          }}
        />
        <button type="submit" className="btn btn-sm" disabled={saving}>
          {saving ? 'Saving…' : 'Set daily plan'}
        </button>
      </span>
      {error && (
        <p className="error" id={`${id}-error`} role="alert">
          {error}
        </p>
      )}
    </form>
  )
}
