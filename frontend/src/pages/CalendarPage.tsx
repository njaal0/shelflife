import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import * as readingTestsApi from '../api/readingTests'
import { ApiError } from '../api/client'
import { useBooks } from '../books/BooksContext'
import { Icon } from '../components/Icon'
import { Spinner } from '../components/EmptyState'
import { addDays, buildMonthGrid, isSameDay, parseDateKey, startOfMonth, toDateKey, WEEKDAY_LABELS } from '../lib/date'
import { estimatedDaysForBook, latestCompletedTest } from '../lib/readingEstimate'
import type { ReadingTestResponse } from '../api/types'

// Fixed (not theme-reactive) so the white chip text always has good contrast —
// var(--amber) in particular turns too light in dark mode for that to hold.
const EVENT_COLORS = ['#3c5a44', '#b5651d', '#4a5d8a', '#8a4a66', '#2f7a68']

interface ScheduledBook {
  id: string
  title: string
  startKey: string
  endKey: string
}

export function CalendarPage() {
  const { books, loading: booksLoading, error: booksError, reload, updateBook, unscheduleBook } = useBooks()
  const [monthStart, setMonthStart] = useState(() => startOfMonth(new Date()))
  const [latestTest, setLatestTest] = useState<ReadingTestResponse | null>(null)
  const [testsLoading, setTestsLoading] = useState(true)
  const [testsFailed, setTestsFailed] = useState(false)
  const [retrying, setRetrying] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [selectedPlanBookId, setSelectedPlanBookId] = useState('')
  const [startDateInput, setStartDateInput] = useState(() => toDateKey(new Date()))
  const [scheduling, setScheduling] = useState(false)

  const loadTests = useCallback(
    () =>
      readingTestsApi
        .listTests(0, 20)
        .then((testsPage) => {
          setLatestTest(latestCompletedTest(testsPage.content))
          setTestsFailed(false)
        })
        .catch(() => setTestsFailed(true))
        .finally(() => setTestsLoading(false)),
    [],
  )

  useEffect(() => {
    void loadTests()
  }, [loadTests])

  useEffect(() => {
    if (latestTest && latestTest.bookPlans.length > 0 && !selectedPlanBookId) {
      setSelectedPlanBookId(latestTest.bookPlans[0].bookEntryId)
    }
  }, [latestTest, selectedPlanBookId])

  const scheduledBooks = useMemo<ScheduledBook[]>(() => {
    return books
      .filter((b) => b.startedAt)
      .map((b) => ({
        id: b.id,
        title: b.title,
        startKey: b.startedAt as string,
        endKey: b.finishedAt ?? (b.startedAt as string),
      }))
      .sort((a, b) => a.startKey.localeCompare(b.startKey) || a.id.localeCompare(b.id))
  }, [books])

  const weeks = useMemo(() => buildMonthGrid(monthStart), [monthStart])

  const previewDays = estimatedDaysForBook(latestTest, selectedPlanBookId)
  const previewEndKey = previewDays != null ? toDateKey(addDays(parseDateKey(startDateInput), previewDays - 1)) : null

  async function handleRetry() {
    setRetrying(true)
    await Promise.all([booksError && reload(), testsFailed && loadTests()])
    setRetrying(false)
  }

  async function handleSchedule(e: FormEvent) {
    e.preventDefault()
    if (!selectedPlanBookId || previewEndKey == null) return
    setError(null)
    setScheduling(true)
    try {
      await updateBook(selectedPlanBookId, { startedAt: startDateInput, finishedAt: previewEndKey })
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not schedule that book.')
    } finally {
      setScheduling(false)
    }
  }

  async function handleUnschedule(bookId: string) {
    setError(null)
    try {
      await unscheduleBook(bookId)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not remove that book from the calendar.')
    }
  }

  if (booksLoading || testsLoading) return <Spinner />

  const monthLabel = monthStart.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })

  return (
    <div className="page">
      <div className="page-header" style={{ justifyContent: 'flex-start' }}>
        <h1>Reading calendar</h1>
        {!testsFailed && (
          <Link to="/reading-test" className="chip">
            {latestTest?.wordsPerMinute != null
              ? `${Math.round(latestTest.wordsPerMinute)} wpm · Retake`
              : 'Set your reading speed'}
          </Link>
        )}
      </div>
      {(booksError || testsFailed) && (
        <div className="error library-error" role="alert">
          <span>Could not load your calendar.</span>
          <button className="btn btn-secondary btn-sm" onClick={handleRetry} disabled={retrying}>
            {retrying ? 'Trying…' : 'Try again'}
          </button>
        </div>
      )}
      {error && <p className="error">{error}</p>}

      <div className="calendar-layout">
        <div className="card schedule-card">
          <h2>Schedule a book</h2>
          {!latestTest && (
            <p className="muted">
              Take the <Link to="/reading-test">reading test</Link> first — scheduling uses its per-book time estimates.
            </p>
          )}
          {latestTest && latestTest.bookPlans.length === 0 && (
            <p className="muted">Your latest reading test has no book estimates yet.</p>
          )}
          {latestTest && latestTest.bookPlans.length > 0 && (
            <form className="form" onSubmit={handleSchedule}>
              <label>
                Book
                <select value={selectedPlanBookId} onChange={(e) => setSelectedPlanBookId(e.target.value)}>
                  {latestTest.bookPlans.map((plan) => (
                    <option key={plan.bookEntryId} value={plan.bookEntryId}>
                      {plan.title}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Start date
                <input type="date" value={startDateInput} onChange={(e) => setStartDateInput(e.target.value)} />
              </label>
              {previewDays != null && previewEndKey && (
                <p className="muted">
                  Estimated finish: <strong>{previewEndKey}</strong> ({previewDays} day{previewDays === 1 ? '' : 's'})
                </p>
              )}
              <button className="btn" type="submit" disabled={scheduling}>
                {scheduling ? 'Scheduling…' : 'Add to calendar'}
              </button>
            </form>
          )}
        </div>

        <div className="calendar-main">
          <div className="calendar-nav">
            <button
              className="icon-button"
              aria-label="Previous month"
              onClick={() => setMonthStart((prev) => new Date(prev.getFullYear(), prev.getMonth() - 1, 1))}
            >
              <Icon name="chevronLeft" />
            </button>
            <h2>{monthLabel}</h2>
            <button
              className="icon-button"
              aria-label="Next month"
              onClick={() => setMonthStart((prev) => new Date(prev.getFullYear(), prev.getMonth() + 1, 1))}
            >
              <Icon name="chevronRight" />
            </button>
            <button className="btn btn-secondary btn-sm" onClick={() => setMonthStart(startOfMonth(new Date()))}>
              Today
            </button>
          </div>

          <div className="calendar-grid">
            <div className="calendar-weekday-row">
              {WEEKDAY_LABELS.map((label) => (
                <div className="calendar-weekday" key={label}>
                  {label}
                </div>
              ))}
            </div>
            {weeks.map((week, weekIndex) => (
              <div className="calendar-week" key={weekIndex}>
                {week.map((date) => {
                  const dateKey = toDateKey(date)
                  const inMonth = date.getMonth() === monthStart.getMonth()
                  return (
                    <div
                      key={dateKey}
                      className={`calendar-day${inMonth ? '' : ' calendar-day-outside'}${
                        isSameDay(date, new Date()) ? ' calendar-day-today' : ''
                      }`}
                    >
                      <span className="calendar-day-number">{date.getDate()}</span>
                      <div className="calendar-day-events">
                        {scheduledBooks.map((book, laneIndex) => {
                          const active = dateKey >= book.startKey && dateKey <= book.endKey
                          return active ? (
                            <div
                              key={book.id}
                              className="calendar-event"
                              style={{ background: EVENT_COLORS[laneIndex % EVENT_COLORS.length] }}
                              title={book.title}
                            >
                              {book.title}
                            </div>
                          ) : (
                            <div key={book.id} className="calendar-event-spacer" />
                          )
                        })}
                      </div>
                    </div>
                  )
                })}
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="card">
        <h2>Scheduled books</h2>
        {scheduledBooks.length === 0 ? (
          <p className="muted">Nothing scheduled yet — use the form above to add a book to the calendar.</p>
        ) : (
          <ul className="scheduled-list">
            {scheduledBooks.map((book, index) => (
              <li key={book.id}>
                <span className="scheduled-dot" style={{ background: EVENT_COLORS[index % EVENT_COLORS.length] }} />
                <span className="scheduled-title">{book.title}</span>
                <span className="muted">
                  {book.startKey} → {book.endKey}
                </span>
                <button className="btn btn-ghost btn-sm" onClick={() => handleUnschedule(book.id)}>
                  <Icon name="trash" size={14} />
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
