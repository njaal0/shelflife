import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import * as booksApi from '../api/books'
import { BookCard } from '../components/BookCard'
import { EmptyState, Spinner } from '../components/EmptyState'
import { Icon } from '../components/Icon'
import type { BookResponse, BookUpdateRequest, Shelf } from '../api/types'

const FILTERS: Array<{ label: string; value: Shelf | 'all' }> = [
  { label: 'All', value: 'all' },
  { label: 'Want to read', value: 'want-to-read' },
  { label: 'Reading', value: 'reading' },
  { label: 'Finished', value: 'finished' },
]

export function ShelvesPage() {
  const [filter, setFilter] = useState<Shelf | 'all'>('all')
  const [books, setBooks] = useState<BookResponse[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    setLoading(true)
    setError(null)
    const fetchBooks = filter === 'all' ? booksApi.getAllShelves() : booksApi.getShelf(filter)
    fetchBooks
      .then((page) => setBooks(page.content))
      .catch(() => setError('Could not load your shelves.'))
      .finally(() => setLoading(false))
  }, [filter])

  async function handleUpdate(id: string, update: BookUpdateRequest) {
    const updated = await booksApi.updateBook(id, update)
    setBooks((prev) => prev.map((b) => (b.id === id ? updated : b)))
  }

  async function handleDelete(id: string) {
    await booksApi.deleteBook(id)
    setBooks((prev) => prev.filter((b) => b.id !== id))
  }

  return (
    <div className="page">
      <div className="page-header">
        <h1>Your shelves</h1>
        <Link to="/search" className="btn btn-secondary">
          <Icon name="plus" size={15} />
          Add a book
        </Link>
      </div>

      <div className="segmented">
        {FILTERS.map((f) => (
          <button key={f.value} className={filter === f.value ? 'active' : ''} onClick={() => setFilter(f.value)}>
            {f.label}
          </button>
        ))}
      </div>

      {loading && <Spinner />}
      {error && <p className="error">{error}</p>}

      {!loading && !error && books.length === 0 && (
        <EmptyState
          icon="shelf"
          title="Nothing here yet"
          description="Search for a book to add it to this shelf."
          action={
            <Link to="/search" className="btn btn-sm">
              Search for a book
            </Link>
          }
        />
      )}

      <div className="book-grid">
        {books.map((book) => (
          <BookCard key={book.id} book={book} onUpdate={handleUpdate} onDelete={handleDelete} />
        ))}
      </div>
    </div>
  )
}
