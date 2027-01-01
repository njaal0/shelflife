import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import type { BookResponse } from '../api/types'
import { useBooks } from '../books/BooksContext'
import { BookPanel } from '../components/BookPanel'
import { Bookshelf } from '../components/Bookshelf'
import { EmptyState, Spinner } from '../components/EmptyState'
import { ReadingSpeedCard } from '../components/ReadingSpeedCard'
import { spineId } from '../lib/spine'
import './library.css'

// Keep in step with the breakpoints in library.css.
const PHONE = '(max-width: 640px)'
const SIDE_BY_SIDE = '(min-width: 900px)'

function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const media = window.matchMedia(query)
      media.addEventListener('change', onChange)
      return () => media.removeEventListener('change', onChange)
    },
    () => window.matchMedia(query).matches,
  )
}

/** The first book being read, otherwise the first book on the shelves. */
function defaultBook(books: BookResponse[]): BookResponse | undefined {
  return (
    books.find((b) => b.shelf === 'reading') ??
    books.find((b) => b.shelf === 'want-to-read') ??
    books[0]
  )
}

export function ShelvesPage() {
  const { books, loading, error, reload } = useBooks()
  // Other pages link to a book here, to fill in its page count.
  const linkedId = useSearchParams()[0].get('book')
  const [selectedId, setSelectedId] = useState(linkedId)
  const [sheetOpen, setSheetOpen] = useState(linkedId !== null)
  const [retrying, setRetrying] = useState(false)
  const [openedByKeyboard, setOpenedByKeyboard] = useState(false)

  const isPhone = useMediaQuery(PHONE)
  const sideBySide = useMediaQuery(SIDE_BY_SIDE)
  const panelRef = useRef<HTMLDialogElement>(null)
  const backdropPressed = useRef(false)
  const clickedByKeyboard = useRef(false)
  const lastPickedId = useRef<string | null>(null)
  const showLinked = useRef(linkedId !== null)

  const selected = books.find((b) => b.id === selectedId) ?? defaultBook(books)
  // Pin the default, so moving it to another shelf doesn't swap the panel to a different book.
  if (selected && selected.id !== selectedId) setSelectedId(selected.id)
  const hasBooks = selected !== undefined

  // One <dialog> serves both layouts, so drafts survive rotating a phone: a modal sheet
  // on phones, a plain in-page panel elsewhere. The `open` attribute is set directly
  // because show() would steal focus.
  useLayoutEffect(() => {
    const panel = panelRef.current
    if (!panel) return
    const isModal = panel.matches(':modal')
    if (isPhone && sheetOpen) {
      if (!isModal) {
        panel.removeAttribute('open')
        panel.showModal()
      }
      return
    }
    if (isModal) panel.close()
    panel.toggleAttribute('open', !isPhone)
  }, [isPhone, sheetOpen, hasBooks])

  // Once the books are there, go to the panel of the linked one. On phones the sheet is open already.
  useEffect(() => {
    if (!hasBooks || !showLinked.current) return
    showLinked.current = false
    if (isPhone) return
    panelRef.current?.focus({ preventScroll: true })
    if (!sideBySide) panelRef.current?.scrollIntoView({ block: 'start' })
  }, [hasBooks, isPhone, sideBySide])

  function focusSpine() {
    if (selected) document.getElementById(spineId(selected.id))?.focus()
  }

  // Stable, so selecting a book doesn't render every spine again.
  const handleSelect = useCallback((id: string) => {
    lastPickedId.current = id
    setSelectedId(id)
    setOpenedByKeyboard(clickedByKeyboard.current)
    if (isPhone) {
      setSheetOpen(true)
    } else if (!sideBySide) {
      const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      panelRef.current?.focus({ preventScroll: true })
      panelRef.current?.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' })
    } else if (clickedByKeyboard.current) {
      panelRef.current?.focus({ preventScroll: true })
    }
  }, [isPhone, sideBySide])

  function handleRemoved(id: string) {
    // The user may have moved on to another book while this one was being removed.
    if (lastPickedId.current !== null && lastPickedId.current !== id) return
    lastPickedId.current = null
    setSheetOpen(false)
    if (!isPhone) panelRef.current?.focus({ preventScroll: true })
  }

  async function handleRetry() {
    setRetrying(true)
    await reload()
    setRetrying(false)
  }

  return (
    <div className="library">
      <h1>Your library</h1>

      {loading ? <Spinner /> : <ReadingSpeedCard />}

      {error && (
        <div className="error library-error" role="alert">
          <span>{error}</span>
          <button className="btn btn-secondary btn-sm" onClick={handleRetry} disabled={retrying}>
            {retrying ? 'Trying…' : 'Try again'}
          </button>
        </div>
      )}

      {!loading && (hasBooks || !error) && (
        <div
          className={`library-layout${hasBooks ? ' library-layout-split' : ''}`}
          onClickCapture={(e) => {
            clickedByKeyboard.current = e.detail === 0
          }}
        >
          <Bookshelf
            books={books}
            selectedId={selected?.id ?? null}
            onSelect={handleSelect}
            prompt={
              !hasBooks && (
                <EmptyState
                  icon="search"
                  title="Your bookcase is ready for its first book"
                  description="Use the search box at the top of the page to find a book and add it here."
                  action={
                    <Link to="/import" className="btn btn-secondary">
                      Import from Goodreads
                    </Link>
                  }
                />
              )
            }
          />

          {selected && (
            <dialog
              ref={panelRef}
              className="library-panel"
              aria-label="Book details"
              tabIndex={-1}
              onClose={() => {
                setSheetOpen(false)
                if (isPhone) focusSpine()
              }}
              // Both press and release must be on the backdrop, so dragging a text
              // selection out of the notes box doesn't close the sheet.
              onPointerDown={(e) => {
                backdropPressed.current = e.target === e.currentTarget
              }}
              onClick={(e) => {
                if (isPhone && backdropPressed.current && e.target === e.currentTarget) setSheetOpen(false)
              }}
            >
              <div className="library-panel-body">
                <button
                  type="button"
                  className={`btn btn-secondary btn-sm panel-close${openedByKeyboard ? ' panel-close-visible' : ''}`}
                  onClick={() => (isPhone ? setSheetOpen(false) : focusSpine())}
                >
                  {isPhone ? 'Close' : 'Back to shelves'}
                </button>
                <BookPanel key={selected.id} book={selected} onRemoved={handleRemoved} />
              </div>
            </dialog>
          )}
        </div>
      )}
    </div>
  )
}
