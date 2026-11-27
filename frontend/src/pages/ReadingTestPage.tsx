import { useEffect, useRef, useState } from 'react'
import * as readingTestsApi from '../api/readingTests'
import * as booksApi from '../api/books'
import { ApiError } from '../api/client'
import { EmptyState, Spinner } from '../components/EmptyState'
import { Icon } from '../components/Icon'
import type { BookResponse, ReadingTestResponse } from '../api/types'

export function ReadingTestPage() {
  const [test, setTest] = useState<ReadingTestResponse | null>(null)
  const [books, setBooks] = useState<BookResponse[]>([])
  const [selectedBookIds, setSelectedBookIds] = useState<Set<string>>(new Set())
  const [elapsedSeconds, setElapsedSeconds] = useState(0)
  const [timerRunning, setTimerRunning] = useState(false)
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

  async function handleStart() {
    setError(null)
    try {
      setTest(await readingTestsApi.startTest())
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not start a reading test.')
    }
  }

  function handleBeginTimer() {
    startTimeRef.current = Date.now()
    setElapsedSeconds(0)
    setTimerRunning(true)
  }

  async function handleFinishTimer() {
    setTimerRunning(false)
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
    <div className="page">
      <h1>Reading speed test</h1>
      {error && <p className="error">{error}</p>}

      {!test && (
        <EmptyState
          icon="clock"
          title="Calibrate your reading speed"
          description="Read a short passage, and we'll estimate how long your saved books will take."
          action={
            <button className="btn" onClick={handleStart}>
              Start test
            </button>
          }
        />
      )}

      {test && test.status === 'IN_PROGRESS' && (
        <div className="page">
          <p className="muted">Read the passage below at your normal pace, then stop the timer.</p>
          <blockquote className="prompt-card">{test.promptText}</blockquote>

          {!timerRunning && elapsedSeconds === 0 && (
            <button className="btn" onClick={handleBeginTimer}>
              Start reading
            </button>
          )}

          {timerRunning && (
            <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '1rem', alignItems: 'flex-start' }}>
              <div className="timer-display">
                {elapsedSeconds}
                <span>seconds</span>
              </div>
              <button className="btn" onClick={handleFinishTimer}>
                I&rsquo;m done reading
              </button>
            </div>
          )}

          {!timerRunning && elapsedSeconds > 0 && (
            <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <p>
                Took <strong>{elapsedSeconds}s</strong>. Pick the books you&rsquo;d like estimates for:
              </p>
              <div className="chip-list">
                {books.map((book) => (
                  <label key={book.id} className={`chip${selectedBookIds.has(book.id) ? ' selected' : ''}`}>
                    <input
                      type="checkbox"
                      checked={selectedBookIds.has(book.id)}
                      onChange={() => toggleBook(book.id)}
                    />
                    {selectedBookIds.has(book.id) && <Icon name="check" size={13} />}
                    {book.title}
                  </label>
                ))}
              </div>
              <button className="btn" onClick={handleFinishTimer} style={{ alignSelf: 'flex-start' }}>
                Calculate estimates
              </button>
            </div>
          )}
        </div>
      )}

      {test && (test.status === 'SUBMITTED' || test.status === 'SCORED') && (
        <div className="page">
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
                      {plan.isPageCountEstimate && <span className="badge badge-amber" style={{ marginLeft: '0.4rem' }}>estimated</span>}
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

          <div className="form-row">
            <input
              type="number"
              placeholder="Minutes per day"
              value={dailyMinutes}
              onChange={(e) => setDailyMinutes(e.target.value)}
            />
            <button className="btn" onClick={handleApplyDailyPlan}>
              Calculate daily plan
            </button>
          </div>

          <button className="btn btn-secondary" style={{ alignSelf: 'flex-start' }} onClick={() => setTest(null)}>
            Start a new test
          </button>
        </div>
      )}
    </div>
  )
}
