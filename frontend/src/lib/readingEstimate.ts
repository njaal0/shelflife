import type { BookResponse, ReadingTestResponse, UserResponse } from '../api/types'
import { addDays, daysBetween, toDateKey } from './date'

/** Same assumption as the backend. */
const WORDS_PER_PAGE = 300

export const MAX_PAGE_COUNT = 50_000

/** How fast, and how long a day, someone reads. */
export type ReadingPace = Pick<UserResponse, 'wordsPerMinute' | 'dailyReadingMinutes'>

/** The newest completed reading test in a list, or null when none has been completed. */
export function latestCompletedTest(tests: ReadingTestResponse[]): ReadingTestResponse | null {
  return tests.find((t) => t.status === 'SUBMITTED' || t.status === 'SCORED') ?? null
}

function readingMinutes(pageCount: number | null, pace: ReadingPace | null): number | null {
  if (!pageCount || !pace?.wordsPerMinute) return null
  return (pageCount * WORDS_PER_PAGE) / pace.wordsPerMinute
}

/** Hours of reading in a book, or null when the page count or the reading speed is missing. */
export function readingHours(pageCount: number | null, pace: ReadingPace | null): number | null {
  const minutes = readingMinutes(pageCount, pace)
  return minutes === null ? null : minutes / 60
}

/** Whole days a book takes at the user's daily minutes, or null when any of the figures is missing. */
export function readingDays(pageCount: number | null, pace: ReadingPace | null): number | null {
  const minutes = readingMinutes(pageCount, pace)
  if (minutes === null || !pace?.dailyReadingMinutes) return null
  // Rounded first, as floating-point error would otherwise add a day to an exact multiple.
  const days = Number((minutes / pace.dailyReadingMinutes).toFixed(6))
  return Math.max(1, Math.ceil(days))
}

/** How far someone is in a book. */
export type BookProgress = Pick<BookResponse, 'pageCount' | 'currentPage'>

/** Pages still to read, or null when the page count or the current page is missing. */
export function pagesLeft({ pageCount, currentPage }: BookProgress): number | null {
  if (!pageCount || currentPage == null) return null
  return Math.max(0, pageCount - currentPage)
}

/** Whole days of reading left, 0 on the last page, or null when any of the figures is missing. */
export function daysLeft(book: BookProgress, pace: ReadingPace | null): number | null {
  const pages = pagesLeft(book)
  if (pages === 0 && pace?.wordsPerMinute && pace.dailyReadingMinutes) return 0
  return readingDays(pages, pace)
}

/** The day the book is finished at this pace, with `today` as the first day of reading. */
export function projectedFinish(book: BookProgress, pace: ReadingPace | null, today: Date): string | null {
  const days = daysLeft(book, pace)
  return days === null ? null : toDateKey(addDays(today, Math.max(1, days) - 1))
}

/** Days the projected finish is after the planned one. Negative when it is ahead of the plan. */
export function daysBehindPlan(
  book: BookProgress & Pick<BookResponse, 'plannedFinish'>,
  pace: ReadingPace | null,
  today: Date,
): number | null {
  const projected = projectedFinish(book, pace, today)
  return projected === null || !book.plannedFinish ? null : daysBetween(book.plannedFinish, projected)
}

/** Such as "2 days behind plan". */
export function describePlanGap(daysBehind: number): string {
  if (daysBehind === 0) return 'on plan'
  return `${describeDays(Math.abs(daysBehind))} ${daysBehind > 0 ? 'behind' : 'ahead of'} plan`
}

/** Rough reading time in words, such as "about 6 hours". */
export function describeHours(hours: number): string {
  const rounded = Math.round(hours)
  if (rounded < 1) return 'less than an hour'
  return `about ${rounded} hour${rounded === 1 ? '' : 's'}`
}

export function describeDays(days: number): string {
  return `${days} day${days === 1 ? '' : 's'}`
}

/** A whole number from `min` to `max` as typed by the user, or null when it is anything else. */
function parseWholeNumber(text: string, min: number, max: number): number | null {
  if (text.trim() === '') return null // which Number() reads as 0
  const number = Number(text)
  return Number.isInteger(number) && number >= min && number <= max ? number : null
}

/** Minutes per day as typed by the user, or null when they don't fit in a day. */
export function parseDailyMinutes(text: string): number | null {
  return parseWholeNumber(text, 1, 1440)
}

export function parsePageCount(text: string): number | null {
  return parseWholeNumber(text, 1, MAX_PAGE_COUNT)
}

/** The page someone is on, where 0 is not started, or null when it isn't in the book. */
export function parseCurrentPage(text: string, pageCount: number | null): number | null {
  return parseWholeNumber(text, 0, pageCount ?? MAX_PAGE_COUNT)
}
