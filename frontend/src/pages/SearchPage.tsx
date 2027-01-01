import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import * as booksApi from '../api/books'
import { ApiError } from '../api/client'
import { useAddSearchResult } from '../books/useAddSearchResult'
import { EmptyState, Spinner } from '../components/EmptyState'
import { Icon } from '../components/Icon'
import { RatingSummary } from '../components/RatingSummary'
import type { BookSearchResult } from '../api/types'

export function SearchPage() {
  const [title, setTitle] = useState('')
  const [author, setAuthor] = useState('')
  const [isbn, setIsbn] = useState('')
  const [results, setResults] = useState<BookSearchResult[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [searching, setSearching] = useState(false)
  const { add, addError, clearAddError, ready, isOwned, isPending } = useAddSearchResult()

  async function handleSearch(e: FormEvent) {
    e.preventDefault()
    if (!title && !author && !isbn) {
      setError('Enter at least a title, author, or ISBN.')
      return
    }
    setError(null)
    clearAddError()
    setSearching(true)
    try {
      setResults(await booksApi.searchBooks({ title, author, isbn }))
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Search is temporarily unavailable. Try again shortly.')
    } finally {
      setSearching(false)
    }
  }

  return (
    <div className="page">
      <h1>Add a book</h1>
      <form onSubmit={handleSearch} className="form-row">
        <input placeholder="Title" value={title} onChange={(e) => setTitle(e.target.value)} />
        <input placeholder="Author" value={author} onChange={(e) => setAuthor(e.target.value)} />
        <input placeholder="ISBN" value={isbn} onChange={(e) => setIsbn(e.target.value)} />
        <button type="submit" className="btn" disabled={searching}>
          <Icon name="search" size={15} />
          {searching ? 'Searching…' : 'Search'}
        </button>
      </form>
      <p className="muted">
        Have your books on Goodreads? <Link to="/import">Import them all at once</Link>.
      </p>

      {error && <p className="error">{error}</p>}
      {addError && <p className="error">{addError}</p>}
      {searching && <Spinner />}

      {results !== null && !searching && results.length === 0 && (
        <EmptyState icon="search" title="No results" description="Try a different title, author, or ISBN." />
      )}

      <div className="book-grid">
        {results?.map((result) => {
          const added = isOwned(result)
          const pending = isPending(result)
          return (
            <div className="book-card" key={result.googleBookId ?? result.title}>
              {result.coverImageUrl ? (
                <img src={result.coverImageUrl} alt="" className="book-cover" />
              ) : (
                <div className="book-cover-placeholder">{result.title.charAt(0).toUpperCase()}</div>
              )}
              <div className="book-info">
                <h3>{result.title}</h3>
                {result.authors && <p className="muted">{result.authors.join(', ')}</p>}
                {result.publisher && <p className="muted">{result.publisher}</p>}
                <RatingSummary googleBookId={result.googleBookId} />
                <button
                  className="btn btn-sm"
                  onClick={() => add(result, 'want-to-read')}
                  disabled={added || pending || !ready}
                >
                  {added ? (
                    <>
                      <Icon name="check" size={14} />
                      Added
                    </>
                  ) : pending ? (
                    'Adding…'
                  ) : (
                    'Add to Want to Read'
                  )}
                </button>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
