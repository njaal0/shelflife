import { useEffect, useRef, useState, type ReactNode, type Ref } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { ApiError } from '../api/client'
import { useAuth } from '../auth/AuthContext'
import { useBooks } from '../books/BooksContext'
import { Spinner } from '../components/EmptyState'
import { DailyMinutesForm } from '../components/ReadingSpeedCard'
import { readingDays, readingHours } from '../lib/readingEstimate'
import { useReadingTest } from '../reading/ReadingTestContext'
import type { ReadingTestResponse } from '../api/types'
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
    body: "We calculate your words-per-minute and use it to estimate how long each of your books will actually take you.",
  },
]

/** Where this visit is with the passage. The elapsed time exists only here, never on the backend. */
type Phase = 'idle' | 'running' | 'stopped' | 'done'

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
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const [phase, setPhase] = useState<Phase>('idle')
  const [elapsedSeconds, setElapsedSeconds] = useState(0)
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

  /** Resumes a test, or times it again. */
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
    setError(null)
    setBusy(true)
    try {
      await completeTest(activeTest.id, elapsedSeconds)
      setPhase('done')
      // The user may have gone to another page while this was being saved.
      if (mounted.current) navigate('/reading-test', { replace: true })
    } catch (err) {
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
              {stage === 'stopped' && (
                <FinishScreen
                  elapsedSeconds={elapsedSeconds}
                  warning={timingWarning(activeTest.promptWordCount, elapsedSeconds)}
                  onReadAgain={handleRead}
                  onFinish={handleFinish}
                  error={error}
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

function FinishScreen({
  elapsedSeconds,
  warning,
  onReadAgain,
  onFinish,
  error,
  finishing,
  stageRef,
}: {
  elapsedSeconds: number
  warning: string | null
  onReadAgain: () => void
  onFinish: () => void
  error: string | null
  finishing: boolean
  stageRef: Ref<HTMLDivElement>
}) {
  return (
    <div className="card test-finish reading-stage" ref={stageRef} tabIndex={-1}>
      <p>
        {warning ? 'You' : 'Nice, you'} read that in <strong>{elapsedSeconds}s</strong>.
      </p>
      {warning && <p className="test-finish-warning">{warning}</p>}
      {/* Shown here, as the top of the page is out of view above the passage. */}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="test-finish-actions">
        <button className="btn" onClick={onFinish} disabled={finishing}>
          {finishing ? 'Saving…' : 'Save my reading speed'}
        </button>
        <button type="button" className="btn btn-secondary" onClick={onReadAgain} disabled={finishing}>
          Read it again
        </button>
      </div>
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
  return (
    <div className="page">
      <p className="result-speed">
        <strong>{wpm(test)}</strong> words a minute
      </p>

      <div className="card">
        <DailyMinutesForm label="How many minutes can you read per day?" />
      </div>

      <BookEstimates />

      <div className="reading-note">
        <Link to="/reading-test?retake=1" className="btn btn-secondary" onClick={onRetake}>
          {retakeStarted ? 'Finish your retake' : 'Take the test again'}
        </Link>
      </div>
    </div>
  )
}

/** What the result means for the books the user is reading or wants to read. */
function BookEstimates() {
  const { user } = useAuth()
  const { books, loading, error, reload } = useBooks()

  if (loading) return <Spinner />
  if (error) {
    return (
      <div className="error reading-retry" role="alert">
        <span>{error}</span>
        <button className="btn btn-secondary btn-sm" onClick={() => void reload()}>
          Try again
        </button>
      </div>
    )
  }

  const current = [...books.filter((b) => b.shelf === 'reading'), ...books.filter((b) => b.shelf === 'want-to-read')]
  if (current.length === 0) {
    return (
      <p className="muted">
        Books you are reading or want to read get their estimate here. Use the search box at the top of the page to add
        one.
      </p>
    )
  }

  const showDays = Boolean(user?.dailyReadingMinutes)
  return (
    <table className="result-table">
      <thead>
        <tr>
          <th scope="col">Book</th>
          <th scope="col">Pages</th>
          <th scope="col">Hours</th>
          {showDays && <th scope="col">Days</th>}
        </tr>
      </thead>
      <tbody>
        {current.map((book) => (
          <tr key={book.id}>
            <th scope="row">{book.title}</th>
            <td>
              {book.pageCount ?? (
                <Link to={`/shelves?book=${book.id}`}>
                  Add<span className="nav-visually-hidden"> the page count of {book.title}</span>
                </Link>
              )}
            </td>
            <td>{readingHours(book.pageCount, user)?.toFixed(1) ?? '–'}</td>
            {showDays && <td>{readingDays(book.pageCount, user) ?? '–'}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  )
}
