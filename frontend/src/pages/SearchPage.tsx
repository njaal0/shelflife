import { useState, type FormEvent } from 'react'
import * as booksApi from '../api/books'
import { ApiError } from '../api/client'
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
  const [addedIds, setAddedIds] = useState<Set<string>>(new Set())
  const [addError, setAddError] = useState<string | null>(null)

  async function handleSearch(e: FormEvent) {
    e.preventDefault()
    if (!title && !author && !isbn) {
      setError('Enter at least a title, author, or ISBN.')
      return
    }
    setError(null)
    setAddError(null)
    setSearching(true)
    try {
      setResults(await booksApi.searchBooks({ title, author, isbn }))
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Search is temporarily unavailable. Try again shortly.')
    } finally {
      setSearching(false)
    }
  }

  async function handleAdd(result: BookSearchResult) {
    setAddError(null)
    try {
      await booksApi.createBook({
        googleBookId: result.googleBookId ?? undefined,
        isbn: result.isbn ?? undefined,
        title: result.title,
        authors: result.authors ?? undefined,
        coverImageUrl: result.coverImageUrl ?? undefined,
        shelf: 'want-to-read',
      })
      if (result.googleBookId) {
        setAddedIds((prev) => new Set(prev).add(result.googleBookId!))
      }
    } catch (err) {
      setAddError(err instanceof ApiError ? err.message : 'Could not add that book.')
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

      {error && <p className="error">{error}</p>}
      {addError && <p className="error">{addError}</p>}
      {searching && <Spinner />}

      {results !== null && !searching && results.length === 0 && (
        <EmptyState icon="search" title="No results" description="Try a different title, author, or ISBN." />
      )}

      <div className="book-grid">
        {results?.map((result) => {
          const added = result.googleBookId ? addedIds.has(result.googleBookId) : false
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
                <button className="btn btn-sm" onClick={() => handleAdd(result)} disabled={added}>
                  {added ? (
                    <>
                      <Icon name="check" size={14} />
                      Added
                    </>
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
