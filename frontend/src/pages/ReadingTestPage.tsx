import { useEffect, useRef, useState } from 'react'
import * as readingTestsApi from '../api/readingTests'
import * as booksApi from '../api/books'
import { ApiError } from '../api/client'
import { Spinner } from '../components/EmptyState'
import { Icon } from '../components/Icon'
import type { BookResponse, ReadingTestResponse } from '../api/types'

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
    body: "We calculate your words-per-minute and use it to estimate how long your saved books will actually take you.",
  },
]

export function ReadingTestPage() {
  const [test, setTest] = useState<ReadingTestResponse | null>(null)
  const [books, setBooks] = useState<BookResponse[]>([])
  const [selectedBookIds, setSelectedBookIds] = useState<Set<string>>(new Set())
  const [elapsedSeconds, setElapsedSeconds] = useState(0)
  const [timerRunning, setTimerRunning] = useState(false)
  const [starting, setStarting] = useState(false)
  const [dailyMinutes, setDailyMinutes] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const startTimeRef = useRef<number | null>(null)

  useEffect(() => {
    // Resume an in-progress test if one exists, instead of forcing a fresh start.
    readingTestsApi
      .listTests()
      .then((page) => {
        const active = page.content.find((t) => t.status === 'IN_PROGRESS' || t.status === 'SCORED')
        if (active) setTest(active)
      })
      .finally(() => setLoading(false))

    booksApi.getAllShelves(0, 100).then((page) => setBooks(page.content))
  }, [])

  useEffect(() => {
    if (!timerRunning) return
    const interval = setInterval(() => {
      if (startTimeRef.current) {
        setElapsedSeconds(Math.round((Date.now() - startTimeRef.current) / 1000))
      }
    }, 500)
    return () => clearInterval(interval)
  }, [timerRunning])

  function beginTimer() {
    startTimeRef.current = Date.now()
    setElapsedSeconds(0)
    setTimerRunning(true)
  }

  async function handleStart() {
    setError(null)
    setStarting(true)
    try {
      const started = await readingTestsApi.startTest()
      setTest(started)
      beginTimer()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not start a reading test.')
    } finally {
      setStarting(false)
    }
  }

  function handleStop() {
    setTimerRunning(false)
  }

  async function handleFinish() {
    if (!test) return
    if (selectedBookIds.size === 0) {
      setError('Select at least one book to estimate.')
      return
    }
    setError(null)
    try {
      setTest(await readingTestsApi.completeTest(test.id, elapsedSeconds, Array.from(selectedBookIds)))
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not complete the reading test.')
    }
  }

  async function handleApplyDailyPlan() {
    if (!test) return
    const minutes = Number(dailyMinutes)
    if (!minutes || minutes <= 0) {
      setError('Enter a positive number of minutes.')
      return
    }
    setError(null)
    try {
      setTest(await readingTestsApi.applyDailyPlan(test.id, minutes))
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not apply the daily plan.')
    }
  }

  function handleRetake() {
    setTest(null)
    setElapsedSeconds(0)
    setTimerRunning(false)
    setSelectedBookIds(new Set())
    setDailyMinutes('')
  }

  function toggleBook(id: string) {
    setSelectedBookIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  if (loading) return <Spinner />

  return (
    <div className={`page${test?.status === 'IN_PROGRESS' ? ' page-reading' : ''}`}>
      <h1>Reading speed test</h1>
      {error && <p className="error">{error}</p>}

      {!test && <IntroScreen onStart={handleStart} starting={starting} />}

      {test && test.status === 'IN_PROGRESS' && (
        <RunningScreen
          promptText={test.promptText ?? ''}
          elapsedSeconds={elapsedSeconds}
          timerRunning={timerRunning}
          books={books}
          selectedBookIds={selectedBookIds}
          onResumeStart={beginTimer}
          onStop={handleStop}
          onToggleBook={toggleBook}
          onFinish={handleFinish}
        />
      )}

      {test && (test.status === 'SUBMITTED' || test.status === 'SCORED') && (
        <ResultsScreen
          test={test}
          dailyMinutes={dailyMinutes}
          onDailyMinutesChange={setDailyMinutes}
          onApplyDailyPlan={handleApplyDailyPlan}
          onRetake={handleRetake}
        />
      )}
    </div>
  )
}

function IntroScreen({ onStart, starting }: { onStart: () => void; starting: boolean }) {
  return (
    <div className="card intro-card fade-in">
      <div className="intro-lead">
        <div className="intro-icon">
          <Icon name="clock" size={26} />
        </div>
        <h2>Find your reading speed</h2>
        <p className="muted">
          A quick, one-time calibration. We'll use it to turn your saved books' page counts into real "how long will
          this take me" estimates.
        </p>
      </div>

      <ol className="steps-list">
        {STEPS.map((step, index) => (
          <li key={step.title}>
            <span className="step-number">{index + 1}</span>
            <div>
              <strong>{step.title}</strong>
              <p className="muted">{step.body}</p>
            </div>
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
  timerRunning,
  books,
  selectedBookIds,
  onResumeStart,
  onStop,
  onToggleBook,
  onFinish,
}: {
  promptText: string
  elapsedSeconds: number
  timerRunning: boolean
  books: BookResponse[]
  selectedBookIds: Set<string>
  onResumeStart: () => void
  onStop: () => void
  onToggleBook: (id: string) => void
  onFinish: () => void
}) {
  const stopped = !timerRunning && elapsedSeconds > 0
  const notYetStarted = !timerRunning && elapsedSeconds === 0

  return (
    <div className="page fade-in">
      <div className={`timer-bar${timerRunning ? ' timer-bar-live' : ''}`}>
        <div className="timer-display">
          {timerRunning && <span className="recording-dot" />}
          {elapsedSeconds}
          <span>seconds</span>
        </div>
        {timerRunning && (
          <button className="btn btn-lg" onClick={onStop}>
            Stop when finished
          </button>
        )}
        {notYetStarted && (
          <button className="btn btn-lg" onClick={onResumeStart}>
            Resume
          </button>
        )}
      </div>

      <blockquote className="prompt-card">{promptText}</blockquote>

      {stopped && (
        <div className="card fade-in" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <p>
            Nice — you read that in <strong>{elapsedSeconds}s</strong>. Pick the books you&rsquo;d like estimates
            for:
          </p>
          <div className="chip-list">
            {books.map((book) => (
              <label key={book.id} className={`chip${selectedBookIds.has(book.id) ? ' selected' : ''}`}>
                <input type="checkbox" checked={selectedBookIds.has(book.id)} onChange={() => onToggleBook(book.id)} />
                {selectedBookIds.has(book.id) && <Icon name="check" size={13} />}
                {book.title}
              </label>
            ))}
          </div>
          <button className="btn" onClick={onFinish} style={{ alignSelf: 'flex-start' }}>
            Calculate estimates
          </button>
        </div>
      )}
    </div>
  )
}

function ResultsScreen({
  test,
  dailyMinutes,
  onDailyMinutesChange,
  onApplyDailyPlan,
  onRetake,
}: {
  test: ReadingTestResponse
  dailyMinutes: string
  onDailyMinutesChange: (value: string) => void
  onApplyDailyPlan: () => void
  onRetake: () => void
}) {
  return (
    <div className="page fade-in">
      <div className="stat-row">
        <div className="stat">
          <span className="stat-value">{test.wordsPerMinute}</span>
          <span className="stat-label">words / minute</span>
        </div>
        <div className="stat">
          <span className="stat-value">
            {test.totalEstimatedDurationDays}d {test.totalEstimatedDurationHours?.toFixed(1)}h
          </span>
          <span className="stat-label">total reading time</span>
        </div>
        {test.status === 'SCORED' && test.totalEstimatedDaysAtDailyReading != null && (
          <div className="stat">
            <span className="stat-value">{test.totalEstimatedDaysAtDailyReading.toFixed(1)}</span>
            <span className="stat-label">days at your pace</span>
          </div>
        )}
      </div>

      <div className="card">
        <div className="plan-list">
          {test.bookPlans.map((plan) => (
            <div className="plan-row" key={plan.bookEntryId}>
              <span className="plan-row-title">{plan.title}</span>
              <span className="plan-row-meta">
                <span>
                  {plan.pageCount} pages
                  {plan.isPageCountEstimate && (
                    <span className="badge badge-amber" style={{ marginLeft: '0.4rem' }}>
                      estimated
                    </span>
                  )}
                </span>
                <span>{plan.estimatedHours}h</span>
                {test.status === 'SCORED' && plan.estimatedDaysAtDailyReading != null && (
                  <span>{plan.estimatedDaysAtDailyReading}d at your pace</span>
                )}
              </span>
            </div>
          ))}
        </div>
      </div>

      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
        <h3>How many minutes can you read per day?</h3>
        <div className="form-row">
          <input
            type="number"
            placeholder="Minutes per day"
            value={dailyMinutes}
            onChange={(e) => onDailyMinutesChange(e.target.value)}
          />
          <button className="btn" onClick={onApplyDailyPlan}>
            Calculate daily plan
          </button>
        </div>
      </div>

      <button className="btn btn-secondary" style={{ alignSelf: 'flex-start' }} onClick={onRetake}>
        Take the test again
      </button>
    </div>
  )
}
