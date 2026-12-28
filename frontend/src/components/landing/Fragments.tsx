import type { CSSProperties } from 'react'
import { buildMonthGrid, toDateKey, WEEKDAY_LABELS } from '../../lib/date'
import {
  DAILY_MINUTES,
  DRACULA,
  EXAMPLE_WORDS_PER_MINUTE,
  exampleDays,
  JANE_EYRE,
  MIDDLEMARCH,
  PERSUASION,
  readingMinutes,
  TIME_MACHINE,
} from './examples'
import { Spine, type SpineData } from './Spine'

const SHELVES: Array<{ name: string; books: SpineData[] }> = [
  {
    name: 'Reading',
    books: [
      ['Middlemarch', 'Eliot', 76, 270, 'moss'],
      ['Walden', 'Thoreau', 46, 238, 'tobacco'],
    ],
  },
  {
    name: 'Want to read',
    books: [
      ['Dracula', 'Stoker', 56, 254, 'aubergine'],
      ['Persuasion', 'Austen', 48, 244, 'oxblood'],
      ['The Time Machine', 'Wells', 42, 248, 'bottle'],
      ['Jane Eyre', 'Brontë', 62, 262, 'inkblue'],
      ['Moby-Dick', 'Melville', 74, 270, 'tobacco'],
      ['Ulysses', 'Joyce', 78, 266, 'bottle'],
      ['Little Women', 'Alcott', 60, 256, 'moss'],
      ['Villette', 'Brontë', 58, 250, 'inkblue'],
    ],
  },
  {
    name: 'Finished',
    books: [
      ['Emma', 'Austen', 54, 252, 'oxblood'],
      ['Frankenstein', 'Shelley', 46, 246, 'aubergine'],
      ['The Odyssey', 'Homer', 66, 264, 'inkblue'],
      ['Hard Times', 'Dickens', 50, 242, 'tobacco'],
      ['Treasure Island', 'Stevenson', 48, 268, 'moss'],
    ],
  },
]

export function ShelfFragment() {
  return (
    <div className="landing-case landing-shelves" aria-hidden="true">
      {SHELVES.map(({ name, books }) => (
        <div key={name} className="landing-bay">
          <p className="landing-bay-label">
            {name} <span>{books.length}</span>
          </p>
          <div className="landing-row">
            {books.map((book) => (
              <Spine key={book[0]} book={book} />
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}

const ESTIMATED = [MIDDLEMARCH, JANE_EYRE, DRACULA, PERSUASION, TIME_MACHINE]

export function EstimatesFragment() {
  return (
    <table className="landing-estimates">
      <caption>
        Example at {EXAMPLE_WORDS_PER_MINUTE} words a minute, {DAILY_MINUTES} minutes a day
      </caption>
      <thead>
        <tr>
          <th scope="col">Book</th>
          <th scope="col">Pages</th>
          <th scope="col">Hours</th>
          <th scope="col">Days</th>
        </tr>
      </thead>
      <tbody>
        {ESTIMATED.map((book) => (
          <tr key={book.title}>
            <th scope="row">{book.title}</th>
            <td>{book.pages}</td>
            <td>{(readingMinutes(book.pages, EXAMPLE_WORDS_PER_MINUTE) / 60).toFixed(1)}</td>
            <td>{exampleDays(book)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/** February 2027: four whole weeks, Monday first. */
const MONTH = new Date(2027, 1, 1)
const WEEKS = buildMonthGrid(MONTH).filter((week) => week.some((date) => date.getMonth() === MONTH.getMonth()))

/** One book after another, each taking as many days as the estimates table says. */
const SCHEDULE = [
  { book: DRACULA, cloth: 'aubergine' },
  { book: PERSUASION, cloth: 'oxblood' },
  { book: TIME_MACHINE, cloth: 'bottle' },
].reduce<Array<{ title: string; cloth: string; first: number; last: number }>>((plan, { book, cloth }) => {
  const first = (plan.at(-1)?.last ?? 0) + 1
  return [...plan, { title: book.title, cloth, first, last: first + exampleDays(book) - 1 }]
}, [])

export function CalendarFragment() {
  return (
    <div className="landing-calendar" aria-hidden="true">
      <p className="landing-month">February 2027</p>
      <div className="landing-week landing-weekdays">
        {WEEKDAY_LABELS.map((label) => (
          <span key={label}>{label}</span>
        ))}
      </div>
      {WEEKS.map((week) => {
        const monday = week[0].getDate()
        return (
          <div key={toDateKey(week[0])} className="landing-week">
            {week.map((date, i) => (
              <span key={toDateKey(date)} className="landing-day" style={{ gridColumn: i + 1 }}>
                {date.getDate()}
              </span>
            ))}
            {SCHEDULE.filter(({ first, last }) => first <= monday + 6 && last >= monday).map(
              ({ title, cloth, first, last }) => (
                <span
                  key={title}
                  className="landing-event"
                  style={
                    {
                      gridColumn: `${Math.max(first - monday, 0) + 1} / ${Math.min(last - monday, 6) + 2}`,
                      '--cloth': `var(--cloth-${cloth})`,
                    } as CSSProperties
                  }
                >
                  {title}
                </span>
              ),
            )}
          </div>
        )
      })}
    </div>
  )
}
