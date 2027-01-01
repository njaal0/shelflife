import { memo, useState, type CSSProperties } from 'react'
import type { BookResponse } from '../api/types'
import { clothClass, spineAuthor, spineHeight, spineId, spineLabel } from '../lib/spine'

/** Cover image, or a plain cloth cover with ruled lines when there is none or it fails to load. */
export function BookCover({ book, className }: { book: BookResponse; className: string }) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null)
  const url = book.coverImageUrl

  if (url && url !== failedUrl) {
    return <img src={url} alt="" loading="lazy" className={className} onError={() => setFailedUrl(url)} />
  }
  return <span className={`${className} cover-letter ${clothClass(book)}`} aria-hidden="true" />
}

interface BookSpineProps {
  book: BookResponse
  selected: boolean
  onSelect: (id: string) => void
}

/** Memoised, as there can be thousands. `onSelect` has to be stable for that to work. */
export const BookSpine = memo(function BookSpine({ book, selected, onSelect }: BookSpineProps) {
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
})
