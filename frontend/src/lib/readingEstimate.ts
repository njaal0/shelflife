import type { ReadingTestResponse } from '../api/types'

/** The newest completed reading test in a list, or null when none has been completed. */
export function latestCompletedTest(tests: ReadingTestResponse[]): ReadingTestResponse | null {
  return tests.find((t) => t.status === 'SUBMITTED' || t.status === 'SCORED') ?? null
}

/** Whole days a book should take, or null when the test has no estimate for it. */
export function estimatedDaysForBook(test: ReadingTestResponse | null, bookId: string): number | null {
  const plan = test?.bookPlans.find((p) => p.bookEntryId === bookId)
  if (!test || !plan) return null
  const days =
    test.status === 'SCORED' && plan.estimatedDaysAtDailyReading != null
      ? plan.estimatedDaysAtDailyReading
      : (plan.estimatedDays ?? 1)
  return Math.max(1, Math.ceil(days))
}

/**
 * Whole days a book should take at the user's daily reading time, or null when no daily plan
 * was made. Without one, estimates assume reading around the clock.
 */
export function dailyPlanDaysForBook(test: ReadingTestResponse | null, bookId: string): number | null {
  if (test?.status !== 'SCORED') return null
  const days = test.bookPlans.find((p) => p.bookEntryId === bookId)?.estimatedDaysAtDailyReading
  return days == null ? null : Math.max(1, Math.ceil(days))
}
