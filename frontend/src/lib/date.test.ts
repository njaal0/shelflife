import { describe, expect, it, vi } from 'vitest'
import { addDays, buildMonthGrid, daysBetween, isSameDay, parseDateKey, startOfMonth, toDateKey, todayKey } from './date'

// Zones with DST in both hemispheres, a skipped midnight (Santiago) and large offsets.
const ZONES = ['UTC', 'Europe/Oslo', 'America/New_York', 'America/Santiago', 'Australia/Lord_Howe', 'Pacific/Kiritimati']

describe.each(ZONES)('dates in %s', (zone) => {
  it('round-trips and steps through every day of two years', () => {
    vi.stubEnv('TZ', zone)
    let expected = Date.UTC(2026, 0, 1)
    for (let i = 0; i < 730; i += 1, expected += 86_400_000) {
      const key = new Date(expected).toISOString().slice(0, 10)
      expect(toDateKey(parseDateKey(key))).toBe(key)
      expect(toDateKey(addDays(parseDateKey('2026-01-01'), i))).toBe(key)
      expect(daysBetween('2026-01-01', key)).toBe(i)
      expect(daysBetween(key, '2026-01-01')).toBe(-i || 0)
    }
  })

  it('builds 42 consecutive days from a Monday, across DST months', () => {
    vi.stubEnv('TZ', zone)
    for (let month = 0; month < 24; month += 1) {
      const start = new Date(2026, month, 1)
      const days = buildMonthGrid(start).flat()
      expect(days).toHaveLength(42)
      expect(days[0].getDay()).toBe(1)
      expect(new Set(days.map(toDateKey)).size).toBe(42)
      expect(days.map(toDateKey)).toContain(toDateKey(start))
    }
  })
})

it('takes today from the time zone of the user', () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(Date.UTC(2027, 0, 1, 23, 30))
  vi.stubEnv('TZ', 'America/New_York')
  expect(todayKey()).toBe('2027-01-01')
  vi.stubEnv('TZ', 'Europe/Oslo')
  expect(todayKey()).toBe('2027-01-02')
})

describe('month and year boundaries', () => {
  it('rolls over', () => {
    expect(toDateKey(addDays(parseDateKey('2026-12-31'), 1))).toBe('2027-01-01')
    expect(toDateKey(addDays(parseDateKey('2028-02-28'), 1))).toBe('2028-02-29')
    expect(toDateKey(addDays(parseDateKey('2027-03-01'), -1))).toBe('2027-02-28')
    expect(toDateKey(startOfMonth(parseDateKey('2027-03-31')))).toBe('2027-03-01')
    expect(isSameDay(new Date(2027, 0, 1, 0, 0), new Date(2027, 0, 1, 23, 59))).toBe(true)
    expect(isSameDay(new Date(2027, 0, 1), new Date(2026, 0, 1))).toBe(false)
  })
})
