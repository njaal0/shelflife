import { useState, type CSSProperties } from 'react'
import type { BookResponse } from '../api/types'
import { clothClass, spineAuthor, spineHeight, spineId, spineLabel } from '../lib/spine'

/** Cover image, or the title's first letter when there is none or it fails to load. */
export function BookCover({ book, className }: { book: BookResponse; className: string }) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null)
  const url = book.coverImageUrl

  if (url && url !== failedUrl) {
    return <img src={url} alt="" loading="lazy" className={className} onError={() => setFailedUrl(url)} />
  }
  return (
    <span className={`${className} cover-letter`} aria-hidden="true">
      {book.title.trim().charAt(0).toUpperCase()}
    </span>
  )
}

interface BookSpineProps {
  book: BookResponse
  selected: boolean
  onSelect: (id: string) => void
}

export function BookSpine({ book, selected, onSelect }: BookSpineProps) {
  const surname = spineAuthor(book)

  return (
    <button
      type="button"
      id={spineId(book.id)}
      className={`spine ${clothClass(book)}`}
      style={{ '--spine-height': `${spineHeight(book)}px` } as CSSProperties}
      aria-label={spineLabel(book)}
      aria-pressed={selected}
      onClick={() => onSelect(book.id)}
    >
      <BookCover book={book} className="spine-cover" />
      <span className="spine-title">{book.title}</span>
      {surname && <span className="spine-author">{surname}</span>}
    </button>
  )
}
