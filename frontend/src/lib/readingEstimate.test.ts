import { describe, expect, it } from 'vitest'
import {
  daysBehindPlan, daysLeft, describeDays, describeHours, describePlanGap, latestCompletedTest, MAX_PAGE_COUNT, pagesLeft,
  parseCurrentPage, parseDailyMinutes, parsePageCount, projectedFinish, readingDays, readingHours,
} from './readingEstimate'
import { aTest } from '../test/fakeApi'

const pace = { wordsPerMinute: 300, dailyReadingMinutes: 30 }

describe('readingHours / readingDays', () => {
  it('makes a 10-hour book 20 days at 30 minutes a day', () => {
    expect(readingHours(600, pace)).toBe(10)
    expect(readingDays(600, pace)).toBe(20)
  })

  it('returns null when a needed figure is missing', () => {
    for (const pages of [null, 0]) {
      expect(readingHours(pages, pace)).toBeNull()
      expect(readingDays(pages, pace)).toBeNull()
    }
    expect(readingHours(100, null)).toBeNull()
    expect(readingHours(100, { wordsPerMinute: null, dailyReadingMinutes: 30 })).toBeNull()
    expect(readingDays(100, { wordsPerMinute: null, dailyReadingMinutes: 30 })).toBeNull()
  })

  it('never assumes reading all day when minutes are unknown', () => {
    const noMinutes = { wordsPerMinute: 300, dailyReadingMinutes: null }
    expect(readingHours(600, noMinutes)).toBe(10)
    expect(readingDays(600, noMinutes)).toBeNull()
  })

  it('rounds days up and never below one', () => {
    expect(readingDays(30, pace)).toBe(1)
    expect(readingDays(31, pace)).toBe(2)
    expect(readingDays(1, { wordsPerMinute: 1000, dailyReadingMinutes: 1440 })).toBe(1)
  })

  it('does not add a day through floating point error on an exact multiple', () => {
    // 181-word passage read in 112 s is saved as 96.96 wpm. 606 * 300 / 96.96 = 1875 minutes = 125 x 15.
    expect(readingDays(606, { wordsPerMinute: 96.96, dailyReadingMinutes: 15 })).toBe(125)
  })
})

describe('progress', () => {
  const today = new Date(2027, 0, 1, 23, 30)
  const at = (currentPage: number | null, over = {}) => ({ pageCount: 600, plannedFinish: '2027-01-10', currentPage, ...over })

  it('counts what is left from the current page', () => {
    expect(pagesLeft(at(420))).toBe(180)
    expect(daysLeft(at(420), pace)).toBe(6)
    expect(daysLeft(at(0), pace)).toBe(20)
  })

  it('has nothing left on the last page, or past it', () => {
    for (const page of [600, 700]) {
      expect(pagesLeft(at(page))).toBe(0)
      expect(daysLeft(at(page), pace)).toBe(0)
      expect(projectedFinish(at(page), pace, today)).toBe('2027-01-01')
    }
  })

  it('counts today as the first day of what is left', () => {
    expect(projectedFinish(at(570), pace, today)).toBe('2027-01-01')
    expect(projectedFinish(at(420), pace, today)).toBe('2027-01-06')
  })

  it('compares the projected finish with the plan', () => {
    expect(daysBehindPlan(at(420), pace, today)).toBe(-4)
    expect(daysBehindPlan(at(300), pace, today)).toBe(0)
    expect(daysBehindPlan(at(240), pace, today)).toBe(2)
    expect(daysBehindPlan(at(570, { plannedFinish: '2026-12-31' }), pace, today)).toBe(1)
    expect([-4, 0, 1].map(describePlanGap)).toEqual(['4 days ahead of plan', 'on plan', '1 day behind plan'])
  })

  it('is null when a needed figure is missing', () => {
    for (const book of [at(null), at(10, { pageCount: null })]) {
      expect(pagesLeft(book)).toBeNull()
      expect(daysLeft(book, pace)).toBeNull()
      expect(projectedFinish(book, pace, today)).toBeNull()
      expect(daysBehindPlan(book, pace, today)).toBeNull()
    }
    for (const page of [10, 600]) {
      expect(daysLeft(at(page), { ...pace, dailyReadingMinutes: null })).toBeNull()
      expect(daysLeft(at(page), { ...pace, wordsPerMinute: null })).toBeNull()
      expect(daysLeft(at(page), null)).toBeNull()
    }
    expect(daysBehindPlan(at(10, { plannedFinish: null }), pace, today)).toBeNull()
  })

  it('accepts a page from 0 up to the last one', () => {
    expect(parseCurrentPage('0', 600)).toBe(0)
    expect(parseCurrentPage('600', 600)).toBe(600)
    expect(parseCurrentPage('50000', null)).toBe(50_000)
    for (const bad of ['', ' ', '-1', '1.5', '601']) expect(parseCurrentPage(bad, 600), bad).toBeNull()
    expect(parseCurrentPage('50001', null)).toBeNull()
  })
})

describe('wording and parsing', () => {
  it('describes hours and days', () => {
    expect(describeHours(0.49)).toBe('less than an hour')
    expect(describeHours(0.5)).toBe('about 1 hour')
    expect(describeHours(1.5)).toBe('about 2 hours')
    expect(describeDays(1)).toBe('1 day')
    expect(describeDays(2)).toBe('2 days')
  })

  it('accepts only whole numbers within the limits', () => {
    expect(parseDailyMinutes('1')).toBe(1)
    expect(parseDailyMinutes('1440')).toBe(1440)
    expect(parsePageCount(String(MAX_PAGE_COUNT))).toBe(50_000)
    for (const bad of ['', ' ', '0', '-1', '1.5', 'abc', 'Infinity']) {
      expect(parseDailyMinutes(bad), bad).toBeNull()
      expect(parsePageCount(bad), bad).toBeNull()
    }
    expect(parseDailyMinutes('1441')).toBeNull()
    expect(parsePageCount('50001')).toBeNull()
  })

  it('takes the first completed test in the newest-first list', () => {
    const done = aTest({ id: 'done', status: 'SCORED' })
    expect(latestCompletedTest([aTest(), done, aTest({ id: 'old', status: 'SUBMITTED' })])).toBe(done)
    expect(latestCompletedTest([aTest(), aTest({ status: 'DRAFT' })])).toBeNull()
  })
})
