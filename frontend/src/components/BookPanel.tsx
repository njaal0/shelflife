import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { useBooks, useNotesDrafts } from '../books/BooksContext'
import { ApiError } from '../api/client'
import type { BookResponse, Shelf } from '../api/types'
import { BookDates } from './BookDates'
import { BookCover } from './BookSpine'
import { Icon } from './Icon'
import { RatingSummary } from './RatingSummary'
import { ReadingProgress } from './ReadingProgress'
import { ReadingTime } from './ReadingTime'
import { StarRating } from './StarRating'

const SHELF_OPTIONS: Array<{ value: Shelf; label: string }> = [
  { value: 'reading', label: 'Reading' },
  { value: 'want-to-read', label: 'Want to read' },
  { value: 'finished', label: 'Finished' },
]

type Section = 'shelf' | 'rating' | 'notes' | 'remove'

interface BookPanelProps {
  /** Render with key={book.id}: drafts and errors belong to a single book. */
  book: BookResponse
  onRemoved: (bookId: string) => void
}

export function BookPanel({ book, onRemoved }: BookPanelProps) {
  const { updateBook, clearRating, removeBook } = useBooks()
  const { drafts, setDraft } = useNotesDrafts()

  const [pendingShelf, setPendingShelf] = useState<Shelf | null>(null)
  // Null when nothing is pending, 0 while the rating is being cleared.
  const [pendingRating, setPendingRating] = useState<number | null>(null)
  const [confirmingRemove, setConfirmingRemove] = useState(false)
  const [saving, setSaving] = useState<ReadonlySet<Section>>(new Set())
  const [errors, setErrors] = useState<Partial<Record<Section, string>>>({})

  const removeButton = useRef<HTMLButtonElement>(null)
  const ratingGroup = useRef<HTMLDivElement>(null)
  const clearRatingHadFocus = useRef(false)
  const shelfSelect = useRef<HTMLSelectElement>(null)
  const finishHadFocus = useRef(false)
  const lastRatingChange = useRef(0)
  const lastShelfChange = useRef(0)

  const savedNotes = book.notes ?? ''
  const notes = drafts[book.id] ?? savedNotes
  const rating = pendingRating ?? book.rating ?? 0
  const hasRating = rating > 0

  // "Clear rating" goes away with the rating. Keep the focus here, on the stars.
  useEffect(() => {
    if (!hasRating && clearRatingHadFocus.current && document.activeElement === document.body) {
      ratingGroup.current?.focus({ preventScroll: true })
    }
    clearRatingHadFocus.current = false
  }, [hasRating])

  // "Move to Finished" goes away with the move. Keep the focus here, on the shelf.
  useEffect(() => {
    if (finishHadFocus.current && document.activeElement === document.body) {
      shelfSelect.current?.focus({ preventScroll: true })
    }
    finishHadFocus.current = false
  }, [book.shelf])

  function setSectionError(section: Section, message: string | undefined) {
    setErrors((prev) => ({ ...prev, [section]: message }))
  }

  /** `isLatest` can turn down the error of a save that a newer one has replaced. */
  async function save(
    section: Section,
    action: () => Promise<unknown>,
    isLatest: () => boolean = () => true,
  ): Promise<void> {
    setSaving((prev) => new Set(prev).add(section))
    setSectionError(section, undefined)
    try {
      await action()
    } catch (err) {
      if (!isLatest()) return
      const message = err instanceof ApiError && err.message ? err.message : 'Could not save that. Please try again.'
      setSectionError(section, message)
    } finally {
      setSaving((prev) => new Set([...prev].filter((s) => s !== section)))
    }
  }

  async function handleShelfChange(shelf: Shelf) {
    lastShelfChange.current += 1
    const change = lastShelfChange.current
    const isLatest = () => change === lastShelfChange.current
    setPendingShelf(shelf)
    await save('shelf', () => updateBook(book.id, { shelf }), isLatest)
    if (isLatest()) setPendingShelf(null)
  }

  async function handleRatingChange(rating: number) {
    lastRatingChange.current += 1
    const change = lastRatingChange.current
    // Counted, as the same rating can be pending twice with a clear in between.
    const isLatest = () => change === lastRatingChange.current
    setPendingRating(rating)
    // Clicking the current star emits 0.
    await save('rating', () => (rating === 0 ? clearRating(book.id) : updateBook(book.id, { rating })), isLatest)
    if (isLatest()) setPendingRating(null)
  }

  function handleNotesChange(value: string) {
    // Back to the saved text means nothing is unsaved. While a save is running, the
    // saved text is about to change, so keep what was typed.
    setDraft(book.id, value === savedNotes && !saving.has('notes') ? null : value)
    setSectionError('notes', undefined)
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
          <div className="panel-rating" role="group" aria-label="Your rating" ref={ratingGroup} tabIndex={-1}>
            <StarRating value={rating} onChange={handleRatingChange} size={20} />
            {hasRating && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => void handleRatingChange(0)}
                onFocus={() => {
                  clearRatingHadFocus.current = true
                }}
                onBlur={(e) => {
                  if (e.relatedTarget) clearRatingHadFocus.current = false
                }}
              >
                Clear rating
              </button>
            )}
          </div>
        </div>
      </div>
      {errorFor('rating')}

      <label className="panel-field">
        Shelf
        <select
          ref={shelfSelect}
          value={pendingShelf ?? book.shelf}
          onChange={(e) => handleShelfChange(e.target.value as Shelf)}
        >
          {SHELF_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
      {errorFor('shelf')}

      {book.shelf === 'reading' && (
        <ReadingProgress
          book={book}
          finishing={pendingShelf === 'finished'}
          onFinish={() => {
            finishHadFocus.current = true
            void handleShelfChange('finished')
          }}
        />
      )}

      <ReadingTime book={book} />

      <BookDates book={book} />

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

      {/* Keyed by rating too, so the average refreshes after you rate the book or clear your rating. */}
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
