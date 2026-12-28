import { useEffect, useRef, useState, type ReactNode, type Ref } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { ApiError } from '../api/client'
import { useBooks } from '../books/BooksContext'
import { Spinner } from '../components/EmptyState'
import { DailyMinutesForm } from '../components/ReadingSpeedCard'
import '../components/reading-speed.css'
import { useReadingTest } from '../reading/ReadingTestContext'
import type { BookResponse, ReadingTestResponse } from '../api/types'
import './reading-test.css'

const STEPS = [
  {
    title: 'Read at your normal pace',
    body: "A short passage appears the moment you press Start — read it like you would any book, don't rush.",
  },
  {
    title: 'Stop the instant you finish',
    body: 'One tap on "Stop when finished" and the clock stops. That timing is all we need.',
  },
  {
    title: 'Get real estimates',
    body: "We calculate your words-per-minute and use it to estimate how long the books you pick will actually take you.",
  },
]

/** Where this visit is with the passage. The elapsed time exists only here, never on the backend. */
type Phase = 'idle' | 'running' | 'stopped' | 'done'

/** The backend can't make an estimate without a Google Books id, and one such book fails the whole test. */
const canEstimate = (book: BookResponse) => Boolean(book.googleBookId)

/** Used when nothing is being read. Few, because the backend looks the books up one at a time. */
const MAX_WANT_TO_READ_DEFAULTS = 3

/** What is selected until the user chooses: the books being read now, and the one that linked here. */
function defaultSelection(estimable: BookResponse[], linkedBookId: string | null): BookResponse[] {
  const current = estimable.filter((b) => b.shelf === 'reading' || b.id === linkedBookId)
  if (current.length > 0) return current
  return estimable.filter((b) => b.shelf === 'want-to-read').slice(0, MAX_WANT_TO_READ_DEFAULTS)
}

/** Outside this range the reader most likely skipped ahead or was called away. */
const MIN_PLAUSIBLE_WPM = 60
const MAX_PLAUSIBLE_WPM = 1000

function timingWarning(wordCount: number | null, seconds: number): string | null {
  if (!wordCount) return null
  const speed = (wordCount * 60) / seconds
  if (speed > MAX_PLAUSIBLE_WPM) return 'That is very quick for this passage. For better estimates, read it again.'
  if (speed < MIN_PLAUSIBLE_WPM) return 'That is very slow for this passage. If you were interrupted, read it again.'
  return null
}

export function ReadingTestPage() {
  const { latestTest, activeTest, loading, error: loadError, reload, startTest, completeTest } = useReadingTest()
  const { books, reload: reloadBooks } = useBooks()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const [phase, setPhase] = useState<Phase>('idle')
  const [elapsedSeconds, setElapsedSeconds] = useState(0)
  // Only what the user changed; every other book follows defaultSelection.
  const [picks, setPicks] = useState<Readonly<Record<string, boolean>>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const startTimeRef = useRef(0)
  const stageRef = useRef<HTMLDivElement>(null)
  const mounted = useRef(false)

  // A completed result stays in view until the user asks for a retake.
  const retaking = params.has('retake') && phase !== 'done'
  const testing = activeTest !== null && (latestTest === null || retaking)
  const stage = testing ? (phase === 'done' ? 'idle' : phase) : latestTest && !retaking ? 'results' : 'intro'

  // Leaving the passage gives up its timing.
  if (!testing && (phase === 'running' || phase === 'stopped')) setPhase('idle')

  const linkedBookId = params.get('book')
  const estimable = books.filter(canEstimate)
  const defaults = defaultSelection(estimable, linkedBookId)
  const selectedIds = estimable.filter((b) => picks[b.id] ?? defaults.includes(b)).map((b) => b.id)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  useEffect(() => {
    if (phase !== 'running') return
    const interval = setInterval(() => setElapsedSeconds(secondsSince(startTimeRef.current)), 500)
    return () => clearInterval(interval)
  }, [phase])

  // The button that was pressed is gone after each step, so move focus along with the content.
  const shownStage = useRef<string | null>(null)
  const currentStage = loading ? null : stage
  useEffect(() => {
    const previous = shownStage.current
    shownStage.current = currentStage
    if (previous === null || currentStage === null || previous === currentStage) return
    stageRef.current?.focus({ preventScroll: true })
    if (currentStage === 'stopped') stageRef.current?.scrollIntoView({ block: 'start' })
    else window.scrollTo(0, 0)
  }, [currentStage])

  function beginTimer() {
    startTimeRef.current = Date.now()
    setElapsedSeconds(0)
    setPhase('running')
  }

  async function handleStart() {
    setError(null)
    setBusy(true)
    try {
      await startTest()
      beginTimer()
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setError('You already have a test in progress, so carry on with that one.')
      } else {
        setError(err instanceof ApiError ? err.message : 'Could not start a reading test.')
      }
    } finally {
      setBusy(false)
    }
  }

  /** Resumes a test, or times it again. The books picked so far stay picked. */
  function handleRead() {
    setError(null)
    beginTimer()
  }

  function handleStop() {
    setElapsedSeconds(Math.max(1, secondsSince(startTimeRef.current)))
    setPhase('stopped')
  }

  async function handleFinish() {
    if (!activeTest) return
    if (selectedIds.length === 0) {
      setError('Select at least one book to estimate.')
      return
    }
    setError(null)
    setBusy(true)
    try {
      await completeTest(activeTest.id, elapsedSeconds, selectedIds)
      setPhase('done')
      // The user may have gone to another page while this was being calculated.
      if (mounted.current) navigate('/reading-test', { replace: true })
    } catch (err) {
      // The code matters, as the test or the user can be missing too.
      if (err instanceof ApiError && err.status === 404 && err.code === 'BOOK_NOT_FOUND') {
        // Fix the choices first, so the defaults don't replace a removed book with others.
        setPicks((prev) => ({ ...Object.fromEntries(estimable.map((b) => [b.id, selectedIds.includes(b.id)])), ...prev }))
        await reloadBooks()
        setError('One of your books was removed. Check the list and try again.')
        return
      }
      setError(err instanceof ApiError ? err.message : 'Could not complete the reading test.')
    } finally {
      setBusy(false)
    }
  }

  async function handleReload() {
    setBusy(true)
    await reload()
    setBusy(false)
  }

  function resetVisit() {
    setPhase('idle')
    setPicks({})
    setError(null)
  }

  if (loading) return <Spinner />

  const keepResult = latestTest && (
    <p className="muted reading-note">
      Your {wpm(latestTest)} wpm result and its estimates stay until you finish a new test.
      <Link to="/reading-test" className="speed-link" onClick={resetVisit}>
        Keep my current result
      </Link>
    </p>
  )

  return (
    <div className="page reading-test">
      <h1>Reading speed test</h1>
      {error && stage !== 'stopped' && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      {loadError && !latestTest && !activeTest ? (
        <div className="error reading-retry" role="alert">
          <span>{loadError}</span>
          <button className="btn btn-secondary btn-sm" onClick={handleReload} disabled={busy}>
            {busy ? 'Trying…' : 'Try again'}
          </button>
        </div>
      ) : (
        <>
          {stage === 'intro' && (
            <div className="page reading-stage" ref={stageRef} tabIndex={-1}>
              {keepResult}
              <BooksNeeded />
              <IntroScreen onStart={handleStart} starting={busy} />
            </div>
          )}

          {activeTest && (stage === 'idle' || stage === 'running' || stage === 'stopped') && (
            <RunningScreen
              promptText={activeTest.promptText ?? ''}
              elapsedSeconds={elapsedSeconds}
              phase={stage}
              stageRef={stageRef}
              onResumeStart={handleRead}
              onStop={handleStop}
            >
              {stage !== 'running' && keepResult}
              {stage === 'idle' && <BooksNeeded />}
              {stage === 'stopped' && (
                <BookPicker
                  elapsedSeconds={elapsedSeconds}
                  warning={timingWarning(activeTest.promptWordCount, elapsedSeconds)}
                  onReadAgain={handleRead}
                  selectedIds={selectedIds}
                  onPick={(changes) => {
                    setPicks((prev) => ({ ...prev, ...changes }))
                    setError(null)
                  }}
                  onFinish={handleFinish}
                  finishError={error}
                  finishing={busy}
                  stageRef={stageRef}
                />
              )}
            </RunningScreen>
          )}

          {stage === 'results' && latestTest && (
            <div className="reading-stage" ref={stageRef} tabIndex={-1}>
              <ResultsScreen test={latestTest} retakeStarted={activeTest !== null} onRetake={resetVisit} />
            </div>
          )}
        </>
      )}
    </div>
  )
}

function secondsSince(time: number): number {
  return Math.round((Date.now() - time) / 1000)
}

function wpm(test: ReadingTestResponse): number {
  return Math.round(test.wordsPerMinute ?? 0)
}

/** A test can only be completed with a book to estimate, so say so before it starts too. */
function BooksNeeded() {
  const { books, loading, error } = useBooks()
  if (loading || error || books.some(canEstimate)) return null
  return (
    <p className="card">
      {books.length === 0
        ? 'You have no saved books yet, and the test needs at least one to estimate.'
        : 'None of your saved books has a page count to look up, and the test needs at least one that does.'}{' '}
      Use the search box at the top of the page to find a book and add it.
    </p>
  )
}

function IntroScreen({ onStart, starting }: { onStart: () => void; starting: boolean }) {
  return (
    <div className="card test-intro">
      <h2>Find your reading speed</h2>
      <p>
        It takes about a minute. We use your speed and your books' page counts to answer "how long will this take me?"
      </p>

      <ol className="test-steps">
        {STEPS.map((step) => (
          <li key={step.title}>
            <strong>{step.title}</strong>
            <p className="muted">{step.body}</p>
          </li>
        ))}
      </ol>

      <button className="btn btn-lg" onClick={onStart} disabled={starting}>
        {starting ? 'Starting…' : 'Start'}
      </button>
    </div>
  )
}

function RunningScreen({
  promptText,
  elapsedSeconds,
  phase,
  stageRef,
  onResumeStart,
  onStop,
  children,
}: {
  promptText: string
  elapsedSeconds: number
  phase: 'idle' | 'running' | 'stopped'
  stageRef: Ref<HTMLDivElement>
  onResumeStart: () => void
  onStop: () => void
  children: ReactNode
}) {
  return (
    <div className="page">
      <div className="test-sheet">
        {/* Hidden until the clock runs, or reading ahead would spoil the timing. */}
        {phase !== 'idle' && (
          <div
            className="test-passage reading-stage"
            ref={phase === 'running' ? stageRef : undefined}
            tabIndex={-1}
            role="group"
            aria-label="Passage to read. The Stop button comes after it."
          >
            {promptText}
          </div>
        )}

        {/* Below the passage, where reading ends. It sticks to the window until then, so Stop is never out of reach. */}
        {phase !== 'stopped' && (
          <div className="timer-bar reading-stage" ref={phase === 'idle' ? stageRef : undefined} tabIndex={-1}>
            {phase === 'idle' ? (
              <p>The passage appears and the clock starts when you press Resume.</p>
            ) : (
              <p className="test-clock">
                <strong>{elapsedSeconds}</strong> seconds
              </p>
            )}
            {phase === 'running' ? (
              <button className="btn btn-lg" onClick={onStop}>
                Stop when finished
              </button>
            ) : (
              <button className="btn btn-lg" onClick={onResumeStart}>
                Resume
              </button>
            )}
          </div>
        )}
      </div>

      {children}
    </div>
  )
}

function BookPicker({
  elapsedSeconds,
  warning,
  onReadAgain,
  selectedIds,
  onPick,
  onFinish,
  finishError,
  finishing,
  stageRef,
}: {
  elapsedSeconds: number
  warning: string | null
  onReadAgain: () => void
  selectedIds: string[]
  onPick: (changes: Record<string, boolean>) => void
  onFinish: () => void
  finishError: string | null
  finishing: boolean
  stageRef: Ref<HTMLDivElement>
}) {
  const { books, loading, error, reload } = useBooks()
  const estimable = books.filter(canEstimate)
  const skipped = books.length - estimable.length
  // Shown here, as the top of the page is out of view above the passage.
  const finishAlert = finishError && (
    <p className="error" role="alert">
      {finishError}
    </p>
  )
  const pickAll = (selected: boolean) => onPick(Object.fromEntries(estimable.map((b) => [b.id, selected])))

  return (
    <div className="card book-picker reading-stage" ref={stageRef} tabIndex={-1}>
      <div className="book-picker-time">
        <p>
          {warning ? 'You' : 'Nice, you'} read that in <strong>{elapsedSeconds}s</strong>.
        </p>
        <button type="button" className="btn btn-secondary btn-sm" onClick={onReadAgain} disabled={finishing}>
          Read it again
        </button>
      </div>

      {warning && <p className="book-picker-warning">{warning}</p>}

      {loading && <Spinner />}

      {error && (
        <div className="error reading-retry" role="alert">
          <span>{error}</span>
          <button className="btn btn-secondary btn-sm" onClick={() => void reload()}>
            Try again
          </button>
        </div>
      )}

      {!loading && !error && estimable.length === 0 && (
        <>
          {finishAlert}
          <BooksNeeded />
          <p className="muted">Stay on this page and your time is kept. The book shows up here once you add it.</p>
        </>
      )}

      {estimable.length > 0 && (
        <>
          <fieldset>
            <legend>Which books would you like estimates for?</legend>
            <div className="book-picker-bar">
              <span className="muted" role="status">
                {selectedIds.length} of {estimable.length} selected
              </span>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => pickAll(true)}>
                Select all
              </button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => pickAll(false)}>
                Select none
              </button>
            </div>
            <div className="book-picker-list">
              {estimable.map((book) => {
                const selected = selectedIds.includes(book.id)
                return (
                  <label key={book.id}>
                    <input type="checkbox" checked={selected} onChange={() => onPick({ [book.id]: !selected })} />
                    {book.title}
                  </label>
                )
              })}
            </div>
          </fieldset>
          {skipped > 0 && (
            <p className="muted">
              {skipped} saved book{skipped === 1 ? ' is' : 's are'} not listed, as there is no page count to look up.
            </p>
          )}
          {finishAlert}
          <button className="btn" onClick={onFinish} disabled={finishing}>
            {finishing ? 'Calculating…' : 'Calculate estimates'}
          </button>
        </>
      )}
    </div>
  )
}

function ResultsScreen({
  test,
  retakeStarted,
  onRetake,
}: {
  test: ReadingTestResponse
  retakeStarted: boolean
  onRetake: () => void
}) {
  const planned = test.status === 'SCORED'
  return (
    <div className="page">
      <dl className="result-figures">
        <div>
          <dt>words / minute</dt>
          <dd>{wpm(test)}</dd>
        </div>
        <div>
          <dt>total reading time</dt>
          <dd>
            {!!test.totalEstimatedDurationDays && `${test.totalEstimatedDurationDays}d `}
            {test.totalEstimatedDurationHours?.toFixed(1)}h
          </dd>
        </div>
        {planned && test.totalEstimatedDaysAtDailyReading != null && (
          <div>
            <dt>days at your pace</dt>
            <dd>{test.totalEstimatedDaysAtDailyReading.toFixed(1)}</dd>
          </div>
        )}
      </dl>

      <table className="result-table">
        <thead>
          <tr>
            <th scope="col">Book</th>
            <th scope="col">Pages</th>
            <th scope="col">Hours</th>
            {planned && <th scope="col">Days</th>}
          </tr>
        </thead>
        <tbody>
          {test.bookPlans.map((plan) => (
            <tr key={plan.bookEntryId}>
              <th scope="row">{plan.title}</th>
              <td>
                {plan.isPageCountEstimate && <span className="muted">est. </span>}
                {plan.pageCount}
              </td>
              <td>{plan.estimatedHours?.toFixed(1)}</td>
              {planned && <td>{plan.estimatedDaysAtDailyReading?.toFixed(1)}</td>}
            </tr>
          ))}
        </tbody>
      </table>

      <div className="card">
        <DailyMinutesForm key={test.id} test={test} label="How many minutes can you read per day?" />
      </div>

      <div className="reading-note">
        <Link to="/reading-test?retake=1" className="btn btn-secondary" onClick={onRetake}>
          {retakeStarted ? 'Finish your retake' : 'Take the test again'}
        </Link>
      </div>
      <p className="muted">Books you did not pick have no estimate. Retake the test to choose again.</p>
    </div>
  )
}
