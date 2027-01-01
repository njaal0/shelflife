import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useBlocker } from 'react-router-dom'
import { getAccessToken } from '../api/client'
import type { Shelf } from '../api/types'
import { useAuth } from '../auth/AuthContext'
import { useBooks } from '../books/BooksContext'
import { useBookImport, type BookImport } from '../books/useBookImport'
import {
  GoodreadsFileError,
  matchingShelf,
  parseGoodreads,
  readGoodreadsFile,
  toImportItem,
  type GoodreadsBook,
  type GoodreadsLibrary,
} from '../lib/goodreads'
import { parseDateKey } from '../lib/date'
import './import.css'

const SHELVES: Array<{ value: Shelf; label: string }> = [
  { value: 'reading', label: 'Reading' },
  { value: 'want-to-read', label: 'Want to read' },
  { value: 'finished', label: 'Finished' },
]

/** What to do with a shelf the user made up on Goodreads. */
type ShelfChoice = Shelf | 'skip'

/** A book that is left out, and why. */
interface LeftOut {
  title: string
  reason: string
}

/** How many tags the preview names. People can have hundreds. */
const MAX_TAGS_NAMED = 5

const numberFormat = new Intl.NumberFormat('en-GB')

function countBooks(count: number): string {
  return `${numberFormat.format(count)} ${count === 1 ? 'book' : 'books'}`
}

function formatDate(key: string): string {
  return parseDateKey(key).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
}

const shelfLabel = (shelf: Shelf) => SHELVES.find(({ value }) => value === shelf)!.label
const shelfName = (exclusiveShelf: string) => exclusiveShelf || 'No shelf'

export function ImportPage() {
  const { user } = useAuth()
  // Keyed, so another user starts afresh and never sees or sends these books.
  return <GoodreadsImport key={user?.id} />
}

function GoodreadsImport() {
  const [library, setLibrary] = useState<GoodreadsLibrary | null>(null)
  const [leftOut, setLeftOut] = useState<LeftOut[]>([])
  // The first step only takes the focus when the user comes back to it.
  const [returned, setReturned] = useState(false)
  const { progress, isRunning, start, resume, giveUp, reset } = useBookImport()
  const running = progress?.status === 'running'

  useEffect(() => {
    if (!running) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [running])

  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      // Logging out is always possible. It removes the token first.
      isRunning() && getAccessToken() !== null && currentLocation.pathname !== nextLocation.pathname,
  )
  useEffect(() => {
    if (blocker.state !== 'blocked') return
    const leave = window.confirm(
      'Your books are still being imported. If you leave now, the rest is not added. You can import the same file again later. Leave anyway?',
    )
    if (leave) blocker.proceed()
    else blocker.reset()
  }, [blocker])

  function startOver() {
    reset()
    setLibrary(null)
    setReturned(true)
  }

  let step: ReactNode
  if (progress?.status === 'finished') {
    step = <Summary progress={progress} leftOut={leftOut} onStartOver={startOver} />
  } else if (progress) {
    step = <Progress progress={progress} onContinue={() => void resume()} onStop={giveUp} />
  } else if (library) {
    step = (
      <Preview
        library={library}
        onStartOver={startOver}
        onImport={(books, skipped) => {
          setLeftOut(skipped)
          void start(books.map(({ book, shelf }) => toImportItem(book, shelf)))
        }}
      />
    )
  } else {
    step = <ChooseFile focusHeading={returned} onRead={setLibrary} />
  }

  return (
    <div className="page import-page">
      <h1>Import from Goodreads</h1>
      {step}
    </div>
  )
}

/** Takes the focus when it appears and when its text changes, as the button that had it is gone. */
function StepHeading({ children, focus = true }: { children: string; focus?: boolean }) {
  const ref = useRef<HTMLHeadingElement>(null)
  useLayoutEffect(() => {
    if (focus) ref.current?.focus()
  }, [focus, children])
  return (
    <h2 ref={ref} tabIndex={-1}>
      {children}
    </h2>
  )
}

function ChooseFile({ focusHeading, onRead }: { focusHeading: boolean; onRead: (library: GoodreadsLibrary) => void }) {
  const [error, setError] = useState<string | null>(null)
  const [reading, setReading] = useState(false)
  const [dragging, setDragging] = useState(false)
  const latestFile = useRef(0)
  const id = useId()

  async function handleFiles(files: FileList | null | undefined) {
    if (!files || files.length === 0) return
    latestFile.current += 1
    const request = latestFile.current
    setError(null)
    if (files.length > 1) {
      setReading(false)
      setError('Choose one file at a time.')
      return
    }
    const file = files[0] // the list may be emptied while this runs
    setReading(true)
    try {
      const library = parseGoodreads(await readGoodreadsFile(file))
      if (request === latestFile.current) onRead(library)
    } catch (err) {
      if (request !== latestFile.current) return
      setReading(false)
      const reason = err instanceof GoodreadsFileError ? err.message : 'That file could not be read. Please try again.'
      setError(`${file.name}: ${reason}`)
    }
  }

  // Anywhere on the page, as the browser would open a file that is dropped beside the box.
  const handleDropped = useRef(handleFiles)
  useEffect(() => {
    handleDropped.current = handleFiles
  })
  useEffect(() => {
    const hasFiles = (e: DragEvent) => e.dataTransfer?.types.includes('Files') ?? false
    function handleDragOver(e: DragEvent) {
      if (!hasFiles(e)) return
      e.preventDefault()
      setDragging(true)
    }
    function handleDragLeave(e: DragEvent) {
      if (e.relatedTarget === null) setDragging(false) // out of the window
    }
    function handleDrop(e: DragEvent) {
      setDragging(false)
      if (!hasFiles(e)) return
      e.preventDefault()
      void handleDropped.current(e.dataTransfer?.files)
    }
    window.addEventListener('dragover', handleDragOver)
    window.addEventListener('dragleave', handleDragLeave)
    window.addEventListener('drop', handleDrop)
    return () => {
      window.removeEventListener('dragover', handleDragOver)
      window.removeEventListener('dragleave', handleDragLeave)
      window.removeEventListener('drop', handleDrop)
    }
  }, [])

  return (
    <>
      <section className="import-section">
        <StepHeading focus={focusHeading}>Get your file from Goodreads</StepHeading>
        <ol className="import-steps">
          <li>
            On the Goodreads website, open <strong>My Books</strong>.
          </li>
          <li>
            Choose <strong>Import and export</strong>, under Tools at the side.
          </li>
          <li>
            Press <strong>Export Library</strong>, wait for the link to your export, and download the file.
          </li>
        </ol>
      </section>

      <section className="import-section">
        <h2>Choose the file</h2>
        <div className={`import-drop${dragging ? ' import-drop-over' : ''}`}>
          <label htmlFor={`${id}-file`}>Goodreads export (CSV file)</label>
          <input
            id={`${id}-file`}
            type="file"
            accept=".csv,text/csv"
            aria-invalid={error !== null}
            aria-describedby={`${error ? `${id}-error ` : ''}${id}-hint`}
            onChange={(e) => {
              void handleFiles(e.target.files)
              e.target.value = '' // lets the same file be chosen again
            }}
          />
          <p className="muted" id={`${id}-hint`}>
            Or drop it here. Nothing is added until you have seen what will happen.
          </p>
        </div>
        {error && (
          <p className="error" id={`${id}-error`} role="alert">
            {error}
          </p>
        )}
        <p className="muted" role="status">
          {reading && 'Reading the file…'}
        </p>
      </section>
    </>
  )
}

interface PreviewProps {
  library: GoodreadsLibrary
  onStartOver: () => void
  onImport: (books: Array<{ book: GoodreadsBook; shelf: Shelf }>, leftOut: LeftOut[]) => void
}

function Preview({ library, onStartOver, onImport }: PreviewProps) {
  const { loading } = useBooks()
  const [choices, setChoices] = useState<ReadonlyMap<string, ShelfChoice>>(new Map())
  const [showMissing, setShowMissing] = useState(false)
  const selects = useRef(new Map<string, HTMLSelectElement>())
  const id = useId()

  const { books, unusable } = library
  const customShelves = new Map<string, number>()
  for (const { exclusiveShelf } of books) {
    if (matchingShelf(exclusiveShelf) === null) {
      customShelves.set(exclusiveShelf, (customShelves.get(exclusiveShelf) ?? 0) + 1)
    }
  }
  const missing = [...customShelves.keys()].filter((name) => !choices.has(name))

  const shelved: Array<{ book: GoodreadsBook; shelf: Shelf }> = []
  const skipped: LeftOut[] = []
  for (const book of books) {
    const shelf = matchingShelf(book.exclusiveShelf) ?? choices.get(book.exclusiveShelf)
    if (shelf === 'skip') {
      skipped.push({ title: book.title, reason: `You left out the shelf “${shelfName(book.exclusiveShelf)}”.` })
    } else if (shelf) shelved.push({ book, shelf })
  }
  const unusableRows = unusable.map(({ row, title, reason }) => ({
    title: title ? `Row ${row}, ${title}` : `Row ${row}`,
    reason,
  }))
  const undated = shelved.flatMap(({ book, shelf }) =>
    book.dateRead && shelf !== 'finished'
      ? [{ title: book.title, reason: `You read it on ${formatDate(book.dateRead)}, but it goes to ${shelfLabel(shelf)}.` }]
      : [],
  )
  const tags = [...new Set(books.flatMap((book) => book.tags))]
  const reread = books.filter((book) => book.readCount > 1).length
  const changed = books.flatMap(({ title, changes }) => (changes.length ? [{ title, reason: changes.join(' ') }] : []))

  function choose(name: string, value: string) {
    const next = new Map(choices)
    if (value) next.set(name, value as ShelfChoice)
    else next.delete(name)
    setChoices(next)
  }

  function handleImport() {
    if (missing.length > 0) {
      setShowMissing(true)
      selects.current.get(missing[0])?.focus()
      return
    }
    onImport(shelved, [...unusableRows, ...skipped])
  }

  return (
    <>
      <section className="import-section">
        <StepHeading>{`${countBooks(books.length)} found`}</StepHeading>
        <dl className="import-counts">
          {SHELVES.map(({ value, label }) => (
            <div key={value}>
              <dt>{label}</dt>
              <dd>{numberFormat.format(shelved.filter(({ shelf }) => shelf === value).length)}</dd>
            </div>
          ))}
        </dl>
        <p className="muted">
          Books already in your library are skipped and stay as they are. Goodreads doesn’t export covers, so these books
          get a plain cloth cover, and don’t show what other readers think.
        </p>
      </section>

      {customShelves.size > 0 && (
        <section className="import-section">
          <h2>Books on other main shelves</h2>
          <p className="muted">
            ShelfLife has three shelves: Reading, Want to read and Finished. Choose where the books with another main
            shelf on Goodreads go.
          </p>
          <div className="form import-shelves">
            {[...customShelves].map(([name, count], index) => {
              const invalid = showMissing && !choices.has(name)
              return (
                <div key={name}>
                  <label>
                    {shelfName(name)} ({countBooks(count)})
                    <select
                      ref={(element) => {
                        if (element) selects.current.set(name, element)
                        else selects.current.delete(name)
                      }}
                      aria-invalid={invalid}
                      aria-describedby={invalid ? `${id}-shelf-${index}` : undefined}
                      value={choices.get(name) ?? ''}
                      onChange={(e) => choose(name, e.target.value)}
                    >
                      <option value="">Choose a shelf</option>
                      {SHELVES.map(({ value, label }) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ))}
                      <option value="skip">Don’t import these</option>
                    </select>
                  </label>
                  {invalid && (
                    <p className="error" id={`${id}-shelf-${index}`}>
                      Choose a shelf, or leave these books out.
                    </p>
                  )}
                </div>
              )
            })}
          </div>
        </section>
      )}

      {(tags.length > 0 || reread > 0) && (
        <section className="import-section">
          <h2>What won’t be imported</h2>
          <ul className="import-steps">
            {tags.length > 0 && (
              <li>
                Goodreads shelves that work as tags, next to the main shelf of a book. In this file:{' '}
                {tags
                  .slice(0, MAX_TAGS_NAMED)
                  .map((tag) => `“${tag}”`)
                  .join(', ')}
                {tags.length > MAX_TAGS_NAMED && ` and ${numberFormat.format(tags.length - MAX_TAGS_NAMED)} more`}.
              </li>
            )}
            {reread > 0 && (
              <li>How many times you have read a book. In this file, {countBooks(reread)}{' '}
                {reread === 1 ? 'was' : 'were'} read more than once.</li>
            )}
          </ul>
        </section>
      )}

      <BookList title="Can’t be imported" books={unusableRows} />
      <BookList title="Imported without the date you read it" books={undated} />
      <BookList title="Imported with a change" books={changed} />

      <div className="import-actions">
        {/* Waits for the library, as a load that is still running would have to start again. */}
        <button
          type="button"
          className="btn"
          onClick={handleImport}
          disabled={loading || (missing.length === 0 && shelved.length === 0)}
        >
          {missing.length > 0 ? 'Import books' : `Import ${countBooks(shelved.length)}`}
        </button>
        <button type="button" className="btn btn-secondary" onClick={onStartOver}>
          Choose another file
        </button>
      </div>
    </>
  )
}

function Progress({ progress, onContinue, onStop }: { progress: BookImport; onContinue: () => void; onStop: () => void }) {
  const { status, items, done, error, canContinue } = progress
  const failed = status === 'failed'
  const described = `${numberFormat.format(done)} of ${countBooks(items.length)} done`

  return (
    <section className="import-section">
      <StepHeading>{failed ? 'The import stopped partway' : 'Importing your books'}</StepHeading>
      <div
        className="progress-bar"
        role="progressbar"
        aria-label="Books imported"
        aria-valuemin={0}
        aria-valuemax={items.length}
        aria-valuenow={done}
        aria-valuetext={described}
      >
        <div style={{ width: `${(done / items.length) * 100}%` }} />
      </div>
      <p role="status">
        {described}
        {failed ? '.' : '. Keep this page open.'}
      </p>
      {failed && (
        <>
          <p className="error" role="alert">
            {error}
          </p>
          <p className="muted">
            What was added stays in your library.
            {canContinue && ' It is safe to continue, as books that are already there are skipped.'}
          </p>
          <div className="import-actions">
            {canContinue && (
              <button type="button" className="btn" onClick={onContinue}>
                Continue
              </button>
            )}
            <button type="button" className="btn btn-secondary" onClick={onStop}>
              Stop here
            </button>
          </div>
        </>
      )}
    </section>
  )
}

function Summary({ progress, leftOut, onStartOver }: { progress: BookImport; leftOut: LeftOut[]; onStartOver: () => void }) {
  const { items, done, added, duplicates, uncertain, unconfirmed, rejected } = progress
  const stopped = done < items.length
  const lost = items.slice(done, done + unconfirmed)
  const unsent = items
    .slice(done + unconfirmed)
    .map(({ title }) => ({ title, reason: 'The import stopped before this book was added.' }))
  const notImported = [...rejected, ...unsent, ...leftOut]

  return (
    <>
      <section className="import-section">
        <StepHeading>{stopped ? 'Import stopped' : 'Import finished'}</StepHeading>
        <dl className="import-counts">
          <div>
            <dt>Added</dt>
            <dd>{numberFormat.format(added)}</dd>
          </div>
          <div>
            <dt>Duplicates</dt>
            <dd>{numberFormat.format(duplicates.length)}</dd>
          </div>
          {lost.length > 0 && (
            <div>
              <dt>Not confirmed</dt>
              <dd>{numberFormat.format(lost.length)}</dd>
            </div>
          )}
          <div>
            <dt>Not imported</dt>
            <dd>{numberFormat.format(notImported.length)}</dd>
          </div>
        </dl>
        {uncertain > 0 && (
          <p className="muted">
            {uncertain === duplicates.length ? 'The duplicates' : `${numberFormat.format(uncertain)} of the duplicates`} may
            have been added by this import, just before it was interrupted.
          </p>
        )}
        {lost.length > 0 && (
          <p className="muted">
            The connection was lost before ShelfLife could answer for {countBooks(lost.length)}. Look in your library to
            see if {lost.length === 1 ? 'it is' : 'they are'} there.
          </p>
        )}
        {stopped && (
          <p className="muted">To add the rest, import the same file again. Books you already have are skipped.</p>
        )}
      </section>

      <BookList title="Not confirmed, may have been added" books={lost} />
      <BookList title="Not imported" books={notImported} />
      <BookList title="Already in your library, or twice in the file" books={duplicates.map((title) => ({ title }))} />

      <div className="import-actions">
        <Link to="/shelves" className="btn">
          Go to your library
        </Link>
        <button type="button" className="btn btn-secondary" onClick={onStartOver}>
          Import another file
        </button>
      </div>
    </>
  )
}

/** Folded away when it is long. */
function BookList({ title, books }: { title: string; books: Array<{ title: string; reason?: string }> }) {
  if (books.length === 0) return null
  return (
    <details className="import-list" open={books.length <= 5}>
      <summary>
        {title} ({numberFormat.format(books.length)})
      </summary>
      <ul>
        {books.map(({ title: bookTitle, reason }, index) => (
          <li key={index}>
            <strong>{bookTitle}</strong>
            {reason && <span className="muted">{reason}</span>}
          </li>
        ))}
      </ul>
    </details>
  )
}
