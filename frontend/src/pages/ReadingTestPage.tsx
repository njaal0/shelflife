import { useEffect, useRef, useState } from 'react'
import * as readingTestsApi from '../api/readingTests'
import * as booksApi from '../api/books'
import { ApiError } from '../api/client'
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

  if (loading) return <p className="status">Loading…</p>

  return (
    <div className="page">
      <h1>Reading speed test</h1>
      {error && <p className="error">{error}</p>}

      {!test && (
        <div>
          <p>Calibrate your reading speed to estimate how long your books will take.</p>
          <button onClick={handleStart}>Start test</button>
        </div>
      )}

      {test && test.status === 'IN_PROGRESS' && (
        <div>
          <p>Read the passage below at your normal pace, then stop the timer.</p>
          <blockquote>{test.promptText}</blockquote>

          {!timerRunning && elapsedSeconds === 0 && <button onClick={handleBeginTimer}>Start reading</button>}

          {timerRunning && (
            <div>
              <p className="status">Reading… {elapsedSeconds}s</p>
              <button onClick={handleFinishTimer}>I'm done</button>
            </div>
          )}

          {!timerRunning && elapsedSeconds > 0 && (
            <div>
              <p>Took {elapsedSeconds}s. Pick the books you want estimates for:</p>
              <div className="checkbox-list">
                {books.map((book) => (
                  <label key={book.id}>
                    <input
                      type="checkbox"
                      checked={selectedBookIds.has(book.id)}
                      onChange={() => toggleBook(book.id)}
                    />
                    {book.title}
                  </label>
                ))}
              </div>
              <button onClick={handleFinishTimer}>Calculate estimates</button>
            </div>
          )}
        </div>
      )}

      {test && (test.status === 'SUBMITTED' || test.status === 'SCORED') && (
        <div>
          <p>
            Calibrated speed: <strong>{test.wordsPerMinute} words/minute</strong>
          </p>

          <table className="plan-table">
            <thead>
              <tr>
                <th>Book</th>
                <th>Pages</th>
                <th>Est. hours</th>
                {test.status === 'SCORED' && <th>Days at your pace</th>}
              </tr>
            </thead>
            <tbody>
              {test.bookPlans.map((plan) => (
                <tr key={plan.bookEntryId}>
                  <td>{plan.title}</td>
                  <td>
                    {plan.pageCount}
                    {plan.isPageCountEstimate && <span className="muted"> (estimated)</span>}
                  </td>
                  <td>{plan.estimatedHours}</td>
                  {test.status === 'SCORED' && <td>{plan.estimatedDaysAtDailyReading}</td>}
                </tr>
              ))}
            </tbody>
          </table>

          <p>
            Total: {test.totalEstimatedDurationDays} days, {test.totalEstimatedDurationHours?.toFixed(1)} hours
            {test.status === 'SCORED' && test.totalEstimatedDaysAtDailyReading != null && (
              <> · {test.totalEstimatedDaysAtDailyReading.toFixed(1)} days at your daily pace</>
            )}
          </p>

          <div className="form-row">
            <input
              type="number"
              placeholder="Minutes per day"
              value={dailyMinutes}
              onChange={(e) => setDailyMinutes(e.target.value)}
            />
            <button onClick={handleApplyDailyPlan}>Calculate daily plan</button>
          </div>

          <button onClick={() => setTest(null)}>Start a new test</button>
        </div>
      )}
    </div>
  )
}
