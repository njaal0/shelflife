import { useId, useMemo, useState, type CSSProperties, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { ApiError } from '../api/client'
import type { BookResponse, Shelf } from '../api/types'
import { useAuth } from '../auth/AuthContext'
import { useBooks } from '../books/BooksContext'
import { Icon } from '../components/Icon'
import { Spinner } from '../components/EmptyState'
import { useKeepFocus } from '../components/useKeepFocus'
import { addDays, buildMonthGrid, isSameDay, parseDateKey, startOfMonth, toDateKey, todayKey, WEEKDAY_LABELS } from '../lib/date'
import { describeDays, readingDays } from '../lib/readingEstimate'
import { useReadingTest } from '../reading/ReadingTestContext'
import './calendar.css'

// Fixed (not theme-reactive) so the white bar text always has good contrast —
// var(--amber) in particular turns too light in dark mode for that to hold.
const EVENT_COLORS = ['#8a4b2a', '#4d5f4a', '#7a3f45', '#4f5a6b', '#6b5a2e']

/** In the order the books are offered for scheduling. */
const SHELVES: Array<{ shelf: Shelf; label: string }> = [
  { shelf: 'reading', label: 'Reading' },
  { shelf: 'want-to-read', label: 'Want to read' },
  { shelf: 'finished', label: 'Finished' },
]

/** Days on the calendar: when a book was planned to be read, or when it actually was. */
interface Span {
  kind: 'planned' | 'actual'
  startKey: string
  endKey: string
  /** What it shows in words, such as "planned 3 Dec to 15 Dec". */
  label: string
}

interface CalendarBook {
  id: string
  title: string
  color: string
  hasPlan: boolean
  /** Nothing left to plan or read, so it is only listed in the months it was read in. */
  isPast: boolean
  /** One or two. A plan that was followed to the day shares one with the actual dates. */
  spans: Span[]
}

/** The part of a span that falls in one week. */
interface WeekBar {
  book: CalendarBook
  span: Span
  lane: number
  startColumn: number
  endColumn: number
}

/** One bar per span in this week, each in the first lane with room for it. */
function layOutWeek(week: Date[], books: CalendarBook[]): { bars: WeekBar[]; laneCount: number } {
  const keys = week.map(toDateKey)
  const lanes: WeekBar[][] = []
  for (const book of books) {
    for (const span of book.spans) {
      const startColumn = keys.findIndex((key) => key >= span.startKey)
      const endColumn = keys.findLastIndex((key) => key <= span.endKey)
      if (startColumn === -1 || endColumn < startColumn) continue
      const isFree = (lane: WeekBar[]) =>
        lane.every((bar) => bar.endColumn < startColumn || bar.startColumn > endColumn)
      const freeLane = lanes.findIndex(isFree)
      const lane = freeLane === -1 ? lanes.length : freeLane
      lanes[lane] = [...(lanes[lane] ?? []), { book, span, lane, startColumn, endColumn }]
    }
  }
  // By book again, so a screen reader hears its plan and its actual dates together.
  const bars = books.flatMap((book) => lanes.flat().filter((bar) => bar.book === book))
  return { bars, laneCount: lanes.length }
}

/** English like the rest of the page, with the year only when it isn't this one. */
function formatDateKey(key: string): string {
  const date = parseDateKey(key)
  const year = date.getFullYear() === new Date().getFullYear() ? undefined : 'numeric'
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year })
}

function describeDates(startKey: string, finishKey: string): string {
  if (finishKey === startKey) return formatDateKey(startKey)
  return `${formatDateKey(startKey)} to ${formatDateKey(finishKey)}`
}

function plannedSpan({ plannedStart, plannedFinish }: BookResponse): Span | null {
  const startKey = plannedStart ?? plannedFinish
  if (!startKey) return null
  const endKey = plannedFinish ?? startKey
  let label = `planned ${describeDates(startKey, endKey)}`
  if (!plannedFinish) label = `planned from ${formatDateKey(startKey)}`
  if (!plannedStart) label = `planned finish ${formatDateKey(endKey)}`
  return { kind: 'planned', startKey, endKey, label }
}

/** Up to today while the book is still being read. */
function actualSpan({ shelf, startedAt, finishedAt }: BookResponse, today: string): Span | null {
  const startKey = startedAt ?? finishedAt
  if (!startKey) return null
  if (!startedAt) return { kind: 'actual', startKey, endKey: startKey, label: `finished ${formatDateKey(startKey)}` }
  if (finishedAt) {
    return { kind: 'actual', startKey, endKey: finishedAt, label: `read ${describeDates(startKey, finishedAt)}` }
  }
  const reading = shelf === 'reading' && startKey <= today
  return {
    kind: 'actual',
    startKey,
    endKey: reading ? today : startKey,
    label: `${reading ? 'reading since' : 'started'} ${formatDateKey(startKey)}`,
  }
}

/** The plan first, then the actual dates, or the two in one when they are the same. */
function bookSpans(book: BookResponse, today: string): Span[] {
  const planned = plannedSpan(book)
  const actual = actualSpan(book, today)
  if (
    planned &&
    actual &&
    book.finishedAt &&
    book.startedAt === book.plannedStart &&
    book.finishedAt === book.plannedFinish
  ) {
    return [{ ...actual, label: `${actual.label}, as planned` }]
  }
  return [planned, actual].filter((span) => span !== null)
}

function firstKey(spans: Span[]): string {
  return spans.reduce((first, { startKey }) => (startKey < first ? startKey : first), spans[0].startKey)
}

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

/** The plan a book already has, or null when it has none. */
function describePlan({ plannedStart, plannedFinish }: BookResponse): string | null {
  if (plannedStart && plannedFinish) return `Already planned for ${describeDates(plannedStart, plannedFinish)}.`
  if (plannedStart) return `Already planned from ${formatDateKey(plannedStart)}, with no finish date.`
  if (plannedFinish) return `Already has a planned finish, ${formatDateKey(plannedFinish)}, but no start date.`
  return null
}

export function CalendarPage() {
  const { books, loading: booksLoading, error: booksError, reload, unscheduleBook } = useBooks()
  const { user } = useAuth()
  const { activeTest, loading: testsLoading } = useReadingTest()
  const [monthStart, setMonthStart] = useState(() => startOfMonth(new Date()))
  const [retrying, setRetrying] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const today = todayKey()
  const calendarBooks = useMemo<CalendarBook[]>(() => {
    return books
      .map((b) => ({
        id: b.id,
        title: b.title,
        hasPlan: Boolean(b.plannedStart || b.plannedFinish),
        isPast: Boolean(b.finishedAt) && !b.plannedStart && !b.plannedFinish,
        spans: bookSpans(b, today),
      }))
      .filter((b) => b.spans.length > 0)
      .sort((a, b) => firstKey(a.spans).localeCompare(firstKey(b.spans)) || a.id.localeCompare(b.id))
      .map((book, index) => ({ ...book, color: EVENT_COLORS[index % EVENT_COLORS.length] }))
  }, [books, today])
  // "Remove" goes away with the plan.
  const keepFocus = useKeepFocus<HTMLElement>(calendarBooks)

  const weeks = useMemo(() => buildMonthGrid(monthStart), [monthStart])
  const firstDay = toDateKey(weeks[0][0])
  const lastDay = toDateKey(weeks[5][6])
  // Years of finished books, such as after an import, would bury the current ones.
  const listedBooks = calendarBooks.filter(
    (book) => !book.isPast || book.spans.some((span) => span.startKey <= lastDay && span.endKey >= firstDay),
  )
  const unlistedCount = calendarBooks.length - listedBooks.length

  async function handleRetry() {
    setRetrying(true)
    await reload()
    setRetrying(false)
  }

  async function handleUnschedule(bookId: string) {
    setError(null)
    try {
      await unscheduleBook(bookId)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not remove that plan.')
    }
  }

  if (booksLoading) return <Spinner />

  const monthLabel = monthStart.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })

  return (
    <div className="page">
      <div className="page-header">
        <h1>Reading calendar</h1>
        {!user?.wordsPerMinute && !testsLoading && (
          <Link to="/reading-test" className="btn btn-secondary btn-sm">
            {activeTest ? 'Finish your reading test' : 'Set your reading speed'}
          </Link>
        )}
      </div>
      {booksError && (
        <div className="error library-error" role="alert">
          <span>Could not load your calendar.</span>
          <button className="btn btn-secondary btn-sm" onClick={handleRetry} disabled={retrying}>
            {retrying ? 'Trying…' : 'Try again'}
          </button>
        </div>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      <div className="calendar-layout">
        <div className="card schedule-card">
          <h2>Schedule a book</h2>
          {books.length > 0 ? (
            <ScheduleForm />
          ) : (
            !booksError && (
              <p className="muted">
                Your library is empty. Use the search box at the top of the page to add a book, then schedule it here.
              </p>
            )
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
              const { bars, laneCount } = layOutWeek(week, calendarBooks)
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
                  {bars.map(({ book, span, lane, startColumn, endColumn }) => {
                    const starts = toDateKey(week[startColumn]) === span.startKey
                    const ends = toDateKey(week[endColumn]) === span.endKey
                    return (
                      <div
                        key={`${book.id} ${span.kind}`}
                        className={`calendar-event calendar-event-${span.kind}${starts ? ' calendar-event-start' : ''}${
                          ends ? ' calendar-event-end' : ''
                        }`}
                        style={
                          {
                            gridColumn: `${startColumn + 1} / ${endColumn + 2}`,
                            gridRow: lane + 2,
                            '--event': book.color,
                          } as CSSProperties
                        }
                        title={`${book.title}, ${span.label}`}
                      >
                        {book.title}
                        <span className="nav-visually-hidden">, {span.label}</span>
                      </div>
                    )
                  })}
                </div>
              )
            })}
          </div>

          {/* The bars say which they are in words too, so this is only for the eye. */}
          <p className="calendar-legend" aria-hidden="true">
            <span>
              <i className="calendar-key calendar-event-planned" /> Planned
            </span>
            <span>
              <i className="calendar-key calendar-event-actual" /> Actually read
            </span>
          </p>
        </div>

        <section className="card scheduled-card" aria-labelledby="scheduled-title" {...keepFocus}>
          <h2 id="scheduled-title">On the calendar</h2>
          {calendarBooks.length === 0 ? (
            <p className="muted">Nothing here yet. Books you plan, and books with reading dates, are listed here.</p>
          ) : (
            listedBooks.length > 0 && (
              <ul className="scheduled-list">
                {listedBooks.map((book) => (
                  <li key={book.id}>
                    <span className="scheduled-dot" style={{ background: book.color }} />
                    <span className="scheduled-title">{book.title}</span>
                    <span className="scheduled-dates">
                      {book.spans.map((span) => (
                        <span key={span.kind}>{capitalize(span.label)}</span>
                      ))}
                    </span>
                    {book.hasPlan && (
                      <button className="btn btn-ghost btn-sm" onClick={() => handleUnschedule(book.id)}>
                        Remove plan <span className="nav-visually-hidden">for {book.title}</span>
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )
          )}
          {unlistedCount > 0 && (
            <p className="muted">
              {unlistedCount} finished {unlistedCount === 1 ? 'book is' : 'books are'} in other months.
            </p>
          )}
        </section>
      </div>
    </div>
  )
}

/**
 * Plans when to read a book, or changes the plan it has. Never touches the actual dates. Without a saved finish date,
 * the finish follows the estimate until the user changes it.
 */
function ScheduleForm() {
  const { books, scheduleBook } = useBooks()
  const { user } = useAuth()
  const [pickedBookId, setPickedBookId] = useState('')
  // For books without a plan. Kept when choosing another one.
  const [newStart, setNewStart] = useState(() => toDateKey(new Date()))
  // These belong to one book, so choosing another shows its own dates or the estimate.
  const [startDraft, setStartDraft] = useState<{ bookId: string; value: string } | null>(null)
  const [finishDraft, setFinishDraft] = useState<{ bookId: string; value: string } | null>(null)
  const [scheduling, setScheduling] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const id = useId()

  const shelves = SHELVES.map(({ shelf, label }) => ({ label, books: books.filter((b) => b.shelf === shelf) })).filter(
    (group) => group.books.length > 0,
  )
  // The picked book may have been removed since.
  const book = books.find((b) => b.id === pickedBookId) ?? shelves[0]?.books[0]
  if (!book) return null

  const plan = describePlan(book)
  const savedFinish = book.plannedFinish
  const start = startDraft?.bookId === book.id ? startDraft.value : plan ? (book.plannedStart ?? '') : newStart
  const days = readingDays(book.pageCount, user)
  // The year guard skips half-typed years such as 0002.
  const estimate = days !== null && start >= '1900' ? toDateKey(addDays(parseDateKey(start), days - 1)) : null
  const editedFinish = finishDraft?.bookId === book.id ? finishDraft.value : null
  const finish = editedFinish ?? savedFinish ?? estimate ?? ''
  // A saved finish date stays when the start moves, so point it out.
  const keptFinish = editedFinish === null && start >= '1900' && start !== book.plannedStart ? savedFinish : null

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (!start || !finish) {
      setError('Choose a start date and a finish date.')
      return
    }
    if (finish < start) {
      setError('The finish date can’t be before the start date.')
      return
    }
    setError(null)
    setScheduling(true)
    try {
      await scheduleBook(book.id, { plannedStart: start, plannedFinish: finish })
      // Back to the saved dates, except where the user has typed since the save began.
      setStartDraft((current) => (current?.bookId === book.id && current.value === start ? null : current))
      setFinishDraft((current) => (current?.bookId === book.id && current.value === finish ? null : current))
    } catch (err) {
      setError(err instanceof ApiError && err.message ? err.message : 'Could not schedule that book.')
    } finally {
      setScheduling(false)
    }
  }

  return (
    <form className="form" onSubmit={handleSubmit} noValidate>
      <label>
        Book
        <select
          value={book.id}
          onChange={(e) => {
            setPickedBookId(e.target.value)
            setError(null)
          }}
        >
          {shelves.map((group) => (
            <optgroup key={group.label} label={group.label}>
              {group.books.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.title}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>
      {plan && (
        <p className="schedule-note muted" role="status">
          {plan}
        </p>
      )}
      <label>
        Start date
        <input
          type="date"
          max="9999-12-31"
          value={start}
          onChange={(e) => {
            setStartDraft({ bookId: book.id, value: e.target.value })
            if (!plan) setNewStart(e.target.value)
            setError(null)
          }}
        />
      </label>
      <label>
        Finish date
        <input
          type="date"
          max="9999-12-31"
          aria-describedby={`${id}-estimate`}
          value={finish}
          onChange={(e) => {
            setFinishDraft({ bookId: book.id, value: e.target.value })
            setError(null)
          }}
        />
      </label>
      <div className="schedule-note muted" id={`${id}-estimate`}>
        {days === null ? (
          <MissingForEstimate book={book} />
        ) : (
          <p>
            Takes you about {describeDays(days)} at {user?.dailyReadingMinutes} min a day
            {estimate && finish !== estimate && `, so until ${formatDateKey(estimate)}`}.
          </p>
        )}
      </div>
      {keptFinish && (
        <p className="schedule-note" role="status">
          {keptFinish < start
            ? `The saved finish date, ${formatDateKey(keptFinish)}, is now before the start date. Choose a new one.`
            : `The finish date is still the saved one, ${formatDateKey(keptFinish)}. Change it if you need to.`}
        </p>
      )}
      {error && (
        <p className="error schedule-note" role="alert">
          {error}
        </p>
      )}
      <button className="btn" type="submit" disabled={scheduling}>
        {scheduling ? 'Saving…' : plan ? 'Change plan' : 'Add to calendar'}
      </button>
    </form>
  )
}

/** Says why a book has no estimated finish date, with a link to fix each reason. */
function MissingForEstimate({ book }: { book: BookResponse }) {
  const { user } = useAuth()
  const { activeTest } = useReadingTest()
  return (
    <>
      <p>Choose the finish date yourself. To estimate it, we still need:</p>
      <ul>
        {book.pageCount === null && (
          <li>
            the book’s page count. <Link to={`/shelves?book=${book.id}`}>Add it</Link>
          </li>
        )}
        {!user?.wordsPerMinute && (
          <li>
            your reading speed. <Link to="/reading-test">{activeTest ? 'Finish' : 'Take'} the test</Link>
          </li>
        )}
        {!user?.dailyReadingMinutes && (
          <li>
            your minutes per day.{' '}
            {user?.wordsPerMinute ? <Link to="/reading-test">Set them</Link> : 'You can set them after the test.'}
          </li>
        )}
      </ul>
    </>
  )
}
