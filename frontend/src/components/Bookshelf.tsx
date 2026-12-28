import type { ReactNode } from 'react'
import type { BookResponse, Shelf } from '../api/types'
import { BookSpine } from './BookSpine'

const PLANKS: Array<{ shelf: Shelf; label: string; empty: string }> = [
  { shelf: 'reading', label: 'Reading', empty: 'Nothing on the go right now.' },
  { shelf: 'want-to-read', label: 'Want to read', empty: 'No books waiting.' },
  { shelf: 'finished', label: 'Finished', empty: 'No finished books yet.' },
]

interface BookshelfProps {
  books: BookResponse[]
  selectedId: string | null
  onSelect: (id: string) => void
  /** Shown inside the bookcase, above the planks. */
  prompt?: ReactNode
}

export function Bookshelf({ books, selectedId, onSelect, prompt }: BookshelfProps) {
  return (
    <div className="bookcase">
      {prompt}
      {PLANKS.map(({ shelf, label, empty }) => {
        const shelved = books.filter((b) => b.shelf === shelf)
        const headingId = `plank-${shelf}`
        return (
          <section key={shelf} className="compartment" aria-labelledby={headingId}>
            <h2 id={headingId} className="plank-label">
              {label} <span className="plank-count">{shelved.length}</span>
            </h2>
            {shelved.length > 0 ? (
              <div className="plank-books">
                {shelved.map((book) => (
                  <BookSpine key={book.id} book={book} selected={book.id === selectedId} onSelect={onSelect} />
                ))}
              </div>
            ) : (
              <p className="plank-empty">{empty}</p>
            )}
          </section>
        )
      })}
    </div>
  )
}
