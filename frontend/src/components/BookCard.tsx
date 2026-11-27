import { useState } from 'react'
import type { BookResponse, BookUpdateRequest, Shelf } from '../api/types'

const SHELVES: Shelf[] = ['want-to-read', 'reading', 'finished']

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
      {book.coverImageUrl && <img src={book.coverImageUrl} alt="" className="book-cover" />}
      <div className="book-info">
        <h3>{book.title}</h3>
        {book.authors && book.authors.length > 0 && <p className="muted">{book.authors.join(', ')}</p>}

        {!editing ? (
          <>
            <p>
              Shelf: <strong>{book.shelf}</strong>
              {book.rating ? ` · Rating: ${book.rating}/6` : ''}
            </p>
            {book.notes && <p className="muted">{book.notes}</p>}
            <div className="book-actions">
              <button onClick={() => setEditing(true)}>Edit</button>
              <button className="danger" onClick={() => onDelete(book.id)}>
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
                    {s}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Rating
              <select value={rating} onChange={(e) => setRating(Number(e.target.value))}>
                <option value={0}>None</option>
                {[1, 2, 3, 4, 5, 6].map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Notes
              <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} />
            </label>
            <div className="book-actions">
              <button onClick={handleSave} disabled={saving}>
                {saving ? 'Saving…' : 'Save'}
              </button>
              <button onClick={() => setEditing(false)}>Cancel</button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
