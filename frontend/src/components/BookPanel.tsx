import { useRef, useState, type FormEvent } from 'react'
import { flushSync } from 'react-dom'
import { Link } from 'react-router-dom'
import { useBooks, useNotesDrafts } from '../books/BooksContext'
import { ApiError } from '../api/client'
import type { BookResponse, Shelf } from '../api/types'
import { addDays, parseDateKey, toDateKey } from '../lib/date'
import { dailyPlanDaysForBook, describeHours } from '../lib/readingEstimate'
import { useReadingTest } from '../reading/ReadingTestContext'
import { BookCover } from './BookSpine'
import { Icon } from './Icon'
import { RatingSummary } from './RatingSummary'
import { StarRating } from './StarRating'
import './reading-speed.css'

const SHELF_OPTIONS: Array<{ value: Shelf; label: string }> = [
  { value: 'reading', label: 'Reading' },
  { value: 'want-to-read', label: 'Want to read' },
  { value: 'finished', label: 'Finished' },
]

type Section = 'shelf' | 'rating' | 'notes' | 'schedule' | 'remove'

interface BookPanelProps {
  /** Render with key={book.id}: date drafts and errors belong to a single book. */
  book: BookResponse
  onRemoved: (bookId: string) => void
}

export function BookPanel({ book, onRemoved }: BookPanelProps) {
  const { updateBook, unscheduleBook, removeBook } = useBooks()
  const { drafts, setDraft } = useNotesDrafts()
  const { latestTest } = useReadingTest()

  const [pendingShelf, setPendingShelf] = useState<Shelf | null>(null)
  const [pendingRating, setPendingRating] = useState<number | null>(null)
  // Null until edited, so an untouched field follows the saved book.
  const [startDraft, setStartDraft] = useState<string | null>(null)
  const [finishDraft, setFinishDraft] = useState<string | null>(null)
  const [confirmingRemove, setConfirmingRemove] = useState(false)
  const [saving, setSaving] = useState<ReadonlySet<Section>>(new Set())
  const [errors, setErrors] = useState<Partial<Record<Section, string>>>({})

  const removeButton = useRef<HTMLButtonElement>(null)
  // The finish date last filled in from the estimate, while it is neither saved nor edited.
  const autofilledFinish = useRef<string | null>(null)

  const savedNotes = book.notes ?? ''
  const notes = drafts[book.id] ?? savedNotes
  const savedStart = book.startedAt ?? ''
  const savedFinish = book.finishedAt ?? ''
  const start = startDraft ?? savedStart
  const finish = finishDraft ?? savedFinish
  const datesChanged = start !== savedStart || finish !== savedFinish
  const estimatedDays = dailyPlanDaysForBook(latestTest, book.id)

  function setSectionError(section: Section, message: string | undefined) {
    setErrors((prev) => ({ ...prev, [section]: message }))
  }

  async function save(section: Section, action: () => Promise<unknown>): Promise<void> {
    setSaving((prev) => new Set(prev).add(section))
    setSectionError(section, undefined)
    try {
      await action()
    } catch (err) {
      const message = err instanceof ApiError && err.message ? err.message : 'Could not save that. Please try again.'
      setSectionError(section, message)
    } finally {
      setSaving((prev) => new Set([...prev].filter((s) => s !== section)))
    }
  }

  async function handleShelfChange(shelf: Shelf) {
    setPendingShelf(shelf)
    await save('shelf', () => updateBook(book.id, { shelf }))
    setPendingShelf((current) => (current === shelf ? null : current))
  }

  async function handleRatingChange(rating: number) {
    // Clicking the current star emits 0, but the backend can't clear a rating.
    if (rating === 0) return
    setPendingRating(rating)
    await save('rating', () => updateBook(book.id, { rating }))
    setPendingRating((current) => (current === rating ? null : current))
  }

  function handleStartChange(value: string) {
    setStartDraft(value)
    setSectionError('schedule', undefined)
    // The year guard skips half-typed years such as 0002.
    if (estimatedDays == null || value < '1900') return
    if (finish === '' || finish === autofilledFinish.current) {
      const estimate = toDateKey(addDays(parseDateKey(value), estimatedDays - 1))
      autofilledFinish.current = estimate
      setFinishDraft(estimate)
    }
  }

  function handleFinishChange(value: string) {
    autofilledFinish.current = null
    setFinishDraft(value)
    setSectionError('schedule', undefined)
  }

  function handleNotesChange(value: string) {
    // Back to the saved text means nothing is unsaved. While a save is running, the
    // saved text is about to change, so keep what was typed.
    setDraft(book.id, value === savedNotes && !saving.has('notes') ? null : value)
    setSectionError('notes', undefined)
  }

  /** Goes back to showing the saved dates, except where the user has typed since the save began. */
  function dropDateDrafts() {
    setStartDraft((current) => (current === start ? null : current))
    setFinishDraft((current) => (current === finish ? null : current))
    if (autofilledFinish.current === finish) autofilledFinish.current = null
  }

  function handleScheduleSubmit(e: FormEvent) {
    e.preventDefault()
    if (start && finish && finish < start) {
      setSectionError('schedule', 'The finish date can’t be before the start date.')
      return
    }
    // Hold on to both values, as clearing below also changes the saved ones shown by default.
    setStartDraft(start)
    setFinishDraft(finish)
    void save('schedule', async () => {
      const dates = { startedAt: start || undefined, finishedAt: finish || undefined }
      // An update can't blank out a single date, so clear both and then set what is left.
      const mustClear = (savedStart && !start) || (savedFinish && !finish)
      if (mustClear) await unscheduleBook(book.id)
      if (start || finish) {
        try {
          await updateBook(book.id, dates)
        } catch (err) {
          if (!mustClear) throw err
          try {
            await updateBook(book.id, dates)
          } catch {
            setSectionError(
              'schedule',
              'The saved dates were cleared, but the new ones could not be saved. Please save them again.',
            )
            return
          }
        }
      }
      dropDateDrafts()
    })
  }

  function handleClearDates() {
    setStartDraft(start)
    setFinishDraft(finish)
    void save('schedule', async () => {
      await unscheduleBook(book.id)
      dropDateDrafts()
    })
  }

  function handleRemove() {
    void save('remove', async () => {
      await removeBook(book.id)
      onRemoved(book.id)
    })
  }

  function cancelRemove() {
    flushSync(() => setConfirmingRemove(false))
    removeButton.current?.focus()
  }

  const errorFor = (section: Section) =>
    errors[section] && (
      <p className="error" role="alert">
        {errors[section]}
      </p>
    )

  return (
    <div className="panel">
      <div className="panel-head">
        <BookCover book={book} className="panel-cover" />
        <div className="panel-heading">
          <h2>{book.title}</h2>
          {book.authors && book.authors.length > 0 && <p className="muted">{book.authors.join(', ')}</p>}
          <div role="group" aria-label="Your rating">
            <StarRating value={pendingRating ?? book.rating ?? 0} onChange={handleRatingChange} size={20} />
          </div>
        </div>
      </div>
      {errorFor('rating')}

      <label className="panel-field">
        Shelf
        <select value={pendingShelf ?? book.shelf} onChange={(e) => handleShelfChange(e.target.value as Shelf)}>
          {SHELF_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
      {errorFor('shelf')}

      <form className="panel-section" onSubmit={handleScheduleSubmit}>
        <div className="panel-dates">
          <label className="panel-field">
            Start
            <input type="date" max="9999-12-31" value={start} onChange={(e) => handleStartChange(e.target.value)} />
          </label>
          <label className="panel-field">
            Finish
            <input type="date" max="9999-12-31" value={finish} onChange={(e) => handleFinishChange(e.target.value)} />
          </label>
        </div>
        {estimatedDays != null ? (
          <p className="muted">
            About {estimatedDays} day{estimatedDays === 1 ? '' : 's'} at your reading pace.
          </p>
        ) : (
          <EstimateHint book={book} />
        )}
        {errorFor('schedule')}
        <div className="panel-actions">
          <button type="submit" className="btn btn-sm" disabled={!datesChanged || saving.has('schedule')}>
            {saving.has('schedule') ? 'Saving…' : 'Save dates'}
          </button>
          {(start || finish || savedStart || savedFinish) && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={handleClearDates}
              disabled={saving.has('schedule')}
            >
              Clear dates
            </button>
          )}
        </div>
      </form>

      <form
        className="panel-section"
        onSubmit={(e) => {
          e.preventDefault()
          void save('notes', () => updateBook(book.id, { notes }))
        }}
      >
        <label className="panel-field">
          Notes
          <textarea rows={3} value={notes} onChange={(e) => handleNotesChange(e.target.value)} />
        </label>
        {errorFor('notes')}
        <div className="panel-actions">
          <button type="submit" className="btn btn-sm" disabled={notes === savedNotes || saving.has('notes')}>
            {saving.has('notes') ? 'Saving…' : 'Save notes'}
          </button>
        </div>
      </form>

      {/* Keyed by rating too, so the average refreshes after you rate the book. */}
      <RatingSummary key={`${book.googleBookId}:${book.rating}`} googleBookId={book.googleBookId} />

      {errorFor('remove')}
      {confirmingRemove ? (
        <div className="panel-actions" role="group" aria-label="Confirm removal">
          <span className="panel-confirm">Remove this book?</span>
          <button type="button" className="btn btn-danger btn-sm" onClick={handleRemove} disabled={saving.has('remove')}>
            {saving.has('remove') ? 'Removing…' : 'Yes, remove'}
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={cancelRemove}
            disabled={saving.has('remove')}
            autoFocus
          >
            Keep it
          </button>
        </div>
      ) : (
        <div className="panel-actions">
          <button
            ref={removeButton}
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setConfirmingRemove(true)}
          >
            <Icon name="trash" size={14} />
            Remove from library
          </button>
        </div>
      )}
    </div>
  )
}

/** Says how to get an estimate in days for a book that has none. */
function EstimateHint({ book }: { book: BookResponse }) {
  const { latestTest, activeTest, loading, error } = useReadingTest()
  if (loading || (error && !latestTest && !activeTest)) return null

  const hours = latestTest?.bookPlans.find((p) => p.bookEntryId === book.id)?.estimatedHours
  if (hours != null) {
    return (
      <p className="muted">
        Takes you {describeHours(hours)}.{' '}
        <Link to="/reading-test" className="speed-link">
          Set your minutes per day
        </Link>
      </p>
    )
  }

  // The backend rejects these, as it has nowhere to look up the page count.
  if (!book.googleBookId) return <p className="muted">There is no page count for this book, so no time estimate.</p>

  // Estimates are only made for the books picked at the end of a test.
  return (
    <p className="muted">
      <Link to={`/reading-test?${latestTest ? 'retake=1&' : ''}book=${book.id}`} className="speed-link">
        {latestTest
          ? 'Retake the reading test to include this book'
          : `${activeTest ? 'Finish' : 'Take'} the reading test for an estimate`}
      </Link>
    </p>
  )
}
