import { useState } from 'react'
import type { BookResponse, BookUpdateRequest, Shelf } from '../api/types'
import { Icon } from './Icon'
import { RatingSummary } from './RatingSummary'
import { StarRating } from './StarRating'

const SHELVES: Shelf[] = ['want-to-read', 'reading', 'finished']
const SHELF_LABELS: Record<Shelf, string> = {
  'want-to-read': 'Want to read',
  reading: 'Reading',
  finished: 'Finished',
}

interface BookCardProps {
  book: BookResponse
  onUpdate: (id: string, update: BookUpdateRequest) => Promise<void>
  onDelete: (id: string) => Promise<void>
}

export function BookCard({ book, onUpdate, onDelete }: BookCardProps) {
  const [editing, setEditing] = useState(false)
  const [shelf, setShelf] = useState<Shelf>(book.shelf)
  const [rating, setRating] = useState(book.rating ?? 0)
  const [notes, setNotes] = useState(book.notes ?? '')
  const [saving, setSaving] = useState(false)

  async function handleSave() {
    setSaving(true)
    try {
      await onUpdate(book.id, { shelf, rating: rating || undefined, notes: notes || undefined })
      setEditing(false)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="book-card">
      {book.coverImageUrl ? (
        <img src={book.coverImageUrl} alt="" className="book-cover" />
      ) : (
        <div className="book-cover-placeholder">{book.title.charAt(0).toUpperCase()}</div>
      )}

      <div className="book-info">
        <h3>{book.title}</h3>
        {book.authors && book.authors.length > 0 && <p className="muted">{book.authors.join(', ')}</p>}

        {!editing ? (
          <>
            <span className="badge">{SHELF_LABELS[book.shelf]}</span>
            {book.rating ? (
              <div className="my-rating">
                <span className="muted">You rated</span>
                <StarRating value={book.rating} size={13} />
              </div>
            ) : null}
            <RatingSummary googleBookId={book.googleBookId} />
            {book.notes && <p className="muted">{book.notes}</p>}
            <div className="book-actions">
              <button className="btn btn-ghost btn-sm" onClick={() => setEditing(true)}>
                <Icon name="pencil" size={14} />
                Edit
              </button>
              <button className="btn btn-ghost btn-sm" onClick={() => onDelete(book.id)}>
                <Icon name="trash" size={14} />
                Remove
              </button>
            </div>
          </>
        ) : (
          <div className="book-edit">
            <label>
              Shelf
              <select value={shelf} onChange={(e) => setShelf(e.target.value as Shelf)}>
                {SHELVES.map((s) => (
                  <option key={s} value={s}>
                    {SHELF_LABELS[s]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Rating
              <StarRating value={rating} onChange={setRating} />
            </label>
            <label>
              Notes
              <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} />
            </label>
            <div className="book-actions">
              <button className="btn btn-sm" onClick={handleSave} disabled={saving}>
                {saving ? 'Saving…' : 'Save'}
              </button>
              <button className="btn btn-secondary btn-sm" onClick={() => setEditing(false)}>
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
