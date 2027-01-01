import { useId, useState, type FormEvent } from 'react'
import { ApiError } from '../api/client'
import type { BookResponse } from '../api/types'
import { useAuth } from '../auth/AuthContext'
import { useBooks } from '../books/BooksContext'
import { addDays, parseDateKey, toDateKey, todayKey } from '../lib/date'
import { readingDays } from '../lib/readingEstimate'
import { useKeepFocus } from './useKeepFocus'

/** The plan for a book and when it was actually read, as far as they make sense on its shelf. */
export function BookDates({ book }: { book: BookResponse }) {
  const { scheduleBook, setReadingDates } = useBooks()
  const { user } = useAuth()
  const { shelf, plannedStart, plannedFinish, startedAt, finishedAt } = book
  const estimatedDays = readingDays(book.pageCount, user)

  function estimateFinish(start: string): string | null {
    // The year guard skips half-typed years such as 0002.
    if (estimatedDays === null || start < '1900') return null
    return toDateKey(addDays(parseDateKey(start), estimatedDays - 1))
  }

  // Dates that are already saved are always shown, whatever the shelf.
  const showPlan = shelf !== 'finished' || plannedStart || plannedFinish
  const showActual = shelf !== 'want-to-read' || startedAt || finishedAt
  const todayFor = shelf === 'reading' && !startedAt ? 'start' : shelf === 'finished' && !finishedAt ? 'finish' : null

  return (
    <>
      {showPlan && (
        <DatesForm
          title="Plan"
          startLabel="Planned start"
          finishLabel="Planned finish"
          action="plan"
          savedStart={plannedStart ?? ''}
          savedFinish={plannedFinish ?? ''}
          estimateFinish={estimateFinish}
          onSave={(start, finish) => scheduleBook(book.id, { plannedStart: start, plannedFinish: finish })}
        />
      )}
      {showActual && (
        <DatesForm
          title="Your reading"
          startLabel="Started"
          finishLabel="Finished"
          action="dates"
          savedStart={startedAt ?? ''}
          savedFinish={finishedAt ?? ''}
          showFinish={shelf === 'finished' || Boolean(finishedAt)}
          todayFor={todayFor}
          onSave={(start, finish) => setReadingDates(book.id, { startedAt: start, finishedAt: finish })}
        />
      )}
    </>
  )
}

interface DatesFormProps {
  title: string
  startLabel: string
  finishLabel: string
  /** What the buttons save and clear. */
  action: string
  savedStart: string
  savedFinish: string
  showFinish?: boolean
  /** Fills in an empty finish date. Left out where a date must never be a guess. */
  estimateFinish?: (start: string) => string | null
  /** The date that gets a button to set it to today. */
  todayFor?: 'start' | 'finish' | null
  /** Sets both dates, where null clears one. */
  onSave: (start: string | null, finish: string | null) => Promise<unknown>
}

function DatesForm({
  title,
  startLabel,
  finishLabel,
  action,
  savedStart,
  savedFinish,
  showFinish = true,
  estimateFinish,
  todayFor = null,
  onSave,
}: DatesFormProps) {
  // Null until edited, so an untouched field follows the saved book.
  const [startDraft, setStartDraft] = useState<string | null>(null)
  // Autofilled means it was filled in from the estimate, and is neither saved nor edited.
  const [finishDraft, setFinishDraft] = useState<{ date: string; autofilled: boolean } | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const titleId = useId()
  // The buttons for today and for clearing go away once the dates are saved.
  const keepFocus = useKeepFocus<HTMLFormElement>(`${savedStart} ${savedFinish}`)

  const start = startDraft ?? savedStart
  // An autofilled date follows the start and the estimate, but holds still while it is being saved.
  const followedFinish = finishDraft?.autofilled && !saving ? autofillFinish(start) : null
  // A date typed before the field was hidden must not be saved unseen.
  const finish = showFinish ? (followedFinish ?? finishDraft?.date ?? savedFinish) : savedFinish
  const changed = start !== savedStart || finish !== savedFinish
  const offerToday = todayFor !== null && (todayFor === 'start' ? start : finish) === ''

  /** Nothing without a start date, and null when there is no estimate to go by. */
  function autofillFinish(startDate: string): string | null {
    return startDate === '' ? '' : (estimateFinish?.(startDate) ?? null)
  }

  function handleStartChange(value: string) {
    setStartDraft(value)
    setError(null)
    // Even without an estimate yet, so an empty finish date is filled in once there is one.
    if (estimateFinish && (finishDraft?.autofilled || finish === '')) {
      setFinishDraft({ date: autofillFinish(value) ?? finish, autofilled: true })
    }
  }

  function handleFinishChange(value: string) {
    setFinishDraft({ date: value, autofilled: false })
    setError(null)
  }

  async function save(newStart: string, newFinish: string) {
    if (newStart && newFinish && newFinish < newStart) {
      setError('The finish date can’t be before the start date.')
      return
    }
    // Hold on to both dates during the save, which also changes the saved ones shown by default.
    setStartDraft(start)
    if (showFinish) setFinishDraft({ date: finish, autofilled: finishDraft?.autofilled ?? false })
    setError(null)
    setSaving(true)
    try {
      await onSave(newStart || null, newFinish || null)
      // Back to showing the saved dates, except where the user has typed since the save began.
      setStartDraft((current) => (current === start ? null : current))
      setFinishDraft((current) => (current?.date === finish ? null : current))
    } catch (err) {
      setError(err instanceof ApiError && err.message ? err.message : 'Could not save that. Please try again.')
    } finally {
      setSaving(false)
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault()
    void save(start, finish)
  }

  function handleToday() {
    const today = todayKey()
    void save(todayFor === 'start' ? today : start, todayFor === 'finish' ? today : finish)
  }

  return (
    <form className="panel-section panel-dates-form" aria-labelledby={titleId} onSubmit={handleSubmit} {...keepFocus}>
      <h3 id={titleId}>{title}</h3>
      <div className="panel-dates">
        <label className="panel-field">
          {startLabel}
          <input type="date" max="9999-12-31" value={start} onChange={(e) => handleStartChange(e.target.value)} />
        </label>
        {showFinish && (
          <label className="panel-field">
            {finishLabel}
            <input type="date" max="9999-12-31" value={finish} onChange={(e) => handleFinishChange(e.target.value)} />
          </label>
        )}
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="panel-actions">
        {offerToday && (
          <button type="button" className="btn btn-secondary btn-sm" onClick={handleToday} disabled={saving}>
            {todayFor === 'start' ? 'Started today' : 'Finished today'}
          </button>
        )}
        <button type="submit" className="btn btn-sm" disabled={!changed || saving}>
          {saving ? 'Saving…' : `Save ${action}`}
        </button>
        {(start || finish || savedStart || savedFinish) && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void save('', '')} disabled={saving}>
            Clear {action}
          </button>
        )}
      </div>
    </form>
  )
}
