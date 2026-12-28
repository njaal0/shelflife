import { useMemo, useState, type CSSProperties, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { ApiError } from '../api/client'
import { useBooks } from '../books/BooksContext'
import { Icon } from '../components/Icon'
import { Spinner } from '../components/EmptyState'
import { addDays, buildMonthGrid, isSameDay, parseDateKey, startOfMonth, toDateKey, WEEKDAY_LABELS } from '../lib/date'
import { estimatedDaysForBook } from '../lib/readingEstimate'
import { useReadingTest } from '../reading/ReadingTestContext'
import './calendar.css'

// Fixed (not theme-reactive) so the white bar text always has good contrast —
// var(--amber) in particular turns too light in dark mode for that to hold.
const EVENT_COLORS = ['#8a4b2a', '#4d5f4a', '#7a3f45', '#4f5a6b', '#6b5a2e']

interface ScheduledBook {
  id: string
  title: string
  startKey: string
  endKey: string
  color: string
  /** The dates in words, such as "3 Dec to 15 Dec". */
  range: string
}

/** The part of a book's bar that falls in one week. */
interface WeekBar {
  book: ScheduledBook
  lane: number
  startColumn: number
  endColumn: number
}

/** One bar per book active this week, each in the first lane that is free where it starts. */
function layOutWeek(week: Date[], books: ScheduledBook[]): { bars: WeekBar[]; laneCount: number } {
  const keys = week.map(toDateKey)
  const laneEnds: number[] = []
  const bars: WeekBar[] = []
  // The books are sorted by start date, so their columns only ever move to the right.
  for (const book of books) {
    const startColumn = keys.findIndex((key) => key >= book.startKey)
    const endColumn = keys.findLastIndex((key) => key <= book.endKey)
    if (startColumn === -1 || endColumn < startColumn) continue
    const freeLane = laneEnds.findIndex((end) => end < startColumn)
    const lane = freeLane === -1 ? laneEnds.length : freeLane
    laneEnds[lane] = endColumn
    bars.push({ book, lane, startColumn, endColumn })
  }
  return { bars, laneCount: laneEnds.length }
}

/** English like the rest of the page, with the year only when it isn't this one. */
function formatDateKey(key: string): string {
  const date = parseDateKey(key)
  const year = date.getFullYear() === new Date().getFullYear() ? undefined : 'numeric'
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year })
}

function describeDates(startKey: string, finishKey: string | null): string {
  if (!finishKey) return `From ${formatDateKey(startKey)}`
  if (finishKey === startKey) return formatDateKey(startKey)
  return `${formatDateKey(startKey)} to ${formatDateKey(finishKey)}`
}

export function CalendarPage() {
  const { books, loading: booksLoading, error: booksError, reload, updateBook, unscheduleBook } = useBooks()
  const { latestTest, activeTest, loading: testsLoading, error: testsError, reload: reloadTests } = useReadingTest()
  const [monthStart, setMonthStart] = useState(() => startOfMonth(new Date()))
  const [retrying, setRetrying] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [pickedBookId, setPickedBookId] = useState('')
  const [startDateInput, setStartDateInput] = useState(() => toDateKey(new Date()))
  const [scheduling, setScheduling] = useState(false)

  // The test keeps its estimates for books that have been removed from the library since.
  const allPlans = latestTest?.bookPlans ?? []
  const plans = booksError ? allPlans : allPlans.filter((p) => books.some((b) => b.id === p.bookEntryId))
  // A newer test can have other books than the one picked here.
  const selectedPlanBookId = (plans.find((p) => p.bookEntryId === pickedBookId) ?? plans[0])?.bookEntryId ?? ''

  const scheduledBooks = useMemo<ScheduledBook[]>(() => {
    return books
      .filter((b) => b.startedAt)
      .map((b) => ({
        id: b.id,
        title: b.title,
        startKey: b.startedAt as string,
        endKey: b.finishedAt ?? (b.startedAt as string),
        range: describeDates(b.startedAt as string, b.finishedAt),
      }))
      .sort((a, b) => a.startKey.localeCompare(b.startKey) || a.id.localeCompare(b.id))
      .map((book, index) => ({ ...book, color: EVENT_COLORS[index % EVENT_COLORS.length] }))
  }, [books])

  const weeks = useMemo(() => buildMonthGrid(monthStart), [monthStart])

  const previewDays = estimatedDaysForBook(latestTest, selectedPlanBookId)
  const previewEndKey = previewDays != null && startDateInput ? toDateKey(addDays(parseDateKey(startDateInput), previewDays - 1)) : null

  async function handleRetry() {
    setRetrying(true)
    await Promise.all([booksError && reload(), testsError && reloadTests()])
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

  const monthLabel = monthStart.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })

  return (
    <div className="page">
      <div className="page-header">
        <h1>Reading calendar</h1>
        {!latestTest && !testsError && (
          <Link to="/reading-test" className="btn btn-secondary btn-sm">
            {activeTest ? 'Finish your reading test' : 'Set your reading speed'}
          </Link>
        )}
      </div>
      {(booksError || testsError) && (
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
          {!latestTest && !testsError && (
            <p className="muted">
              Take the <Link to="/reading-test">reading test</Link> first — scheduling uses its per-book time estimates.
            </p>
          )}
          {latestTest && allPlans.length === 0 && (
            <p className="muted">Your latest reading test has no book estimates yet.</p>
          )}
          {allPlans.length > 0 && plans.length === 0 && (
            <p className="muted">
              The books in your latest reading test are no longer in your library.{' '}
              <Link to="/reading-test?retake=1">Take the test again</Link> to get estimates for other books.
            </p>
          )}
          {plans.length > 0 && (
            <form className="form" onSubmit={handleSchedule}>
              <label>
                Book
                <select value={selectedPlanBookId} onChange={(e) => setPickedBookId(e.target.value)}>
                  {plans.map((plan) => (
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
                  Estimated finish: <strong>{formatDateKey(previewEndKey)}</strong> ({previewDays}&nbsp;day{previewDays === 1 ? '' : 's'})
                </p>
              )}
              <button className="btn" type="submit" disabled={scheduling || previewEndKey == null}>
                {scheduling ? 'Scheduling…' : 'Add to calendar'}
              </button>
            </form>
          )}
        </div>

        <div className="calendar-main">
          <div className="calendar-nav">
            <h2>{monthLabel}</h2>
            <button
              className="icon-button"
              aria-label="Previous month"
              onClick={() => setMonthStart((prev) => new Date(prev.getFullYear(), prev.getMonth() - 1, 1))}
            >
              <Icon name="chevronLeft" />
            </button>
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
            {weeks.map((week) => {
              const { bars, laneCount } = layOutWeek(week, scheduledBooks)
              return (
                <div
                  className="calendar-week"
                  key={toDateKey(week[0])}
                  style={{ '--lanes': Math.max(1, laneCount) } as CSSProperties}
                >
                  {week.map((date, column) => {
                    const inMonth = date.getMonth() === monthStart.getMonth()
                    return (
                      <div
                        key={column}
                        className={`calendar-day${inMonth ? '' : ' calendar-day-outside'}${
                          isSameDay(date, new Date()) ? ' calendar-day-today' : ''
                        }`}
                        style={{ gridColumn: column + 1 }}
                      >
                        <span className="calendar-day-number">{date.getDate()}</span>
                      </div>
                    )
                  })}
                  {bars.map(({ book, lane, startColumn, endColumn }) => {
                    const starts = toDateKey(week[startColumn]) === book.startKey
                    const ends = toDateKey(week[endColumn]) === book.endKey
                    return (
                      <div
                        key={book.id}
                        className={`calendar-event${starts ? ' calendar-event-start' : ''}${
                          ends ? ' calendar-event-end' : ''
                        }`}
                        style={{
                          gridColumn: `${startColumn + 1} / ${endColumn + 2}`,
                          gridRow: lane + 2,
                          background: book.color,
                        }}
                        title={`${book.title}, ${book.range}`}
                      >
                        {book.title}
                        <span className="nav-visually-hidden">, {book.range}</span>
                      </div>
                    )
                  })}
                </div>
              )
            })}
          </div>
        </div>

        <section className="card scheduled-card" aria-labelledby="scheduled-title">
          <h2 id="scheduled-title">Scheduled books</h2>
          {scheduledBooks.length === 0 ? (
            <p className="muted">Nothing scheduled yet. Books you add to the calendar are listed here.</p>
          ) : (
            <ul className="scheduled-list">
              {scheduledBooks.map((book) => (
                <li key={book.id}>
                  <span className="scheduled-dot" style={{ background: book.color }} />
                  <span className="scheduled-title">{book.title}</span>
                  <span className="scheduled-dates">{book.range}</span>
                  <button className="btn btn-ghost btn-sm" onClick={() => handleUnschedule(book.id)}>
                    Remove<span className="nav-visually-hidden"> {book.title}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  )
}
