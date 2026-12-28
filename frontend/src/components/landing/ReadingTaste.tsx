import { useRef, useState, type MouseEvent } from 'react'
import { Link } from 'react-router-dom'
import { DAILY_MINUTES, readingDays } from './examples'

const PASSAGE =
  'The kettle had gone quiet by the time Maren found the book again. It was on the second shelf, behind a row of ' +
  'atlases nobody had opened in years, its blue cover faded to the colour of rain. She carried it to the chair ' +
  'beside the fire, turned past the pages she remembered, and stopped at the one she did not. Outside, snow had ' +
  'begun to settle on the gate. She read on until the last log fell in.'
const PASSAGE_WORDS = PASSAGE.split(' ').length

const BOOK_PAGES = 300

/** Outside this range the visitor skipped ahead or was called away. */
const MIN_SECONDS = 5
const MAX_SECONDS = 180

type Phase =
  | { name: 'idle' }
  | { name: 'reading' }
  | { name: 'too-fast' }
  | { name: 'too-slow' }
  | { name: 'result'; wordsPerMinute: number; days: number }

function score(seconds: number): Phase {
  if (seconds < MIN_SECONDS) return { name: 'too-fast' }
  if (seconds > MAX_SECONDS) return { name: 'too-slow' }
  // To the nearest five: one short passage cannot support more precision than that.
  const wordsPerMinute = Math.round((PASSAGE_WORDS * 60) / seconds / 5) * 5
  return { name: 'result', wordsPerMinute, days: readingDays(BOOK_PAGES, wordsPerMinute) }
}

/** A short, private version of the reading test. Nothing leaves the page. */
export function ReadingTaste() {
  const [phase, setPhase] = useState<Phase>({ name: 'idle' })
  const startedAt = useRef(0)

  const reading = phase.name === 'reading'
  const finished = phase.name !== 'idle' && !reading

  function handleClick(e: MouseEvent) {
    // The button changes role in place, so a double-click must not count as two presses.
    if (e.detail > 1) return
    if (reading) {
      setPhase(score((performance.now() - startedAt.current) / 1000))
    } else {
      startedAt.current = performance.now()
      setPhase({ name: 'reading' })
    }
  }

  return (
    <div className="landing-page-card">
      <p className="landing-running-head">
        <span>Reading test, short version</span>
        <span>{PASSAGE_WORDS} words</span>
      </p>

      {phase.name === 'idle' && (
        <div className="landing-page-idle">
          <p className="landing-page-lead">Read one short paragraph at the pace you would read a novel.</p>
          <p>The paragraph appears and the clock starts when you press Start. Press Done at the last word.</p>
        </div>
      )}
      {reading && <p className="landing-passage">{PASSAGE}</p>}

      {/* Always mounted, so that screen readers announce what changes inside it. */}
      <div role="status" className="landing-taste-status">
        {reading && <p className="landing-visually-hidden">The clock is running. The passage is above the Done button.</p>}
        {phase.name === 'too-fast' && (
          <Retry title="That was too quick to measure." body="Try again, and press Done once you have read every word." />
        )}
        {phase.name === 'too-slow' && (
          <Retry title="The clock ran past three minutes." body="If you were called away, try again when you can read it in one go." />
        )}
        {phase.name === 'result' && <Result wordsPerMinute={phase.wordsPerMinute} days={phase.days} />}
      </div>

      <div className="landing-actions">
        <button type="button" className={`btn btn-lg${finished ? ' btn-secondary' : ''}`} onClick={handleClick}>
          {reading ? 'Done' : finished ? 'Try again' : 'Start'}
        </button>
        {phase.name === 'result' && (
          <Link to="/register" className="btn btn-lg">
            Estimate your own books
          </Link>
        )}
      </div>
    </div>
  )
}

function Retry({ title, body }: { title: string; body: string }) {
  return (
    <div className="landing-page-idle">
      <p className="landing-page-lead">{title}</p>
      <p>{body}</p>
    </div>
  )
}

function Result({ wordsPerMinute, days }: { wordsPerMinute: number; days: number }) {
  return (
    <div className="landing-result">
      <p>
        You read about <strong>{wordsPerMinute}</strong> words a minute.
      </p>
      <p>
        A {BOOK_PAGES}-page book takes about{' '}
        <strong>
          {days} {days === 1 ? 'day' : 'days'}
        </strong>{' '}
        at {DAILY_MINUTES} minutes a day.
      </p>
    </div>
  )
}
