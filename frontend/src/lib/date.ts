// Local-date helpers. Deliberately avoid toISOString()/Date parsing of plain
// "YYYY-MM-DD" strings — both go through UTC and can shift the date by a day
// depending on the viewer's timezone.

export function toDateKey(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

/** Today for the user, whatever day it is in UTC. */
export function todayKey(): string {
  return toDateKey(new Date())
}

export function parseDateKey(key: string): Date {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(y, m - 1, d)
}

export function addDays(date: Date, days: number): Date {
  const copy = new Date(date)
  copy.setDate(copy.getDate() + days)
  return copy
}

/** Days from one date to another, negative when `toKey` is the earlier one. */
export function daysBetween(fromKey: string, toKey: string): number {
  // Rounded, as a day with a clock change is an hour shorter or longer.
  return Math.round((parseDateKey(toKey).getTime() - parseDateKey(fromKey).getTime()) / 86_400_000)
}

export function isSameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
}

export function startOfMonth(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), 1)
}

/** Monday-first weekday index: Monday = 0 ... Sunday = 6. */
function mondayIndex(jsDay: number): number {
  return (jsDay + 6) % 7
}

/** A fixed 6-week (42-day) grid covering the month, including leading/trailing days. */
export function buildMonthGrid(monthStart: Date): Date[][] {
  const leading = mondayIndex(monthStart.getDay())
  const gridStart = addDays(monthStart, -leading)

  const weeks: Date[][] = []
  for (let w = 0; w < 6; w++) {
    const week: Date[] = []
    for (let d = 0; d < 7; d++) {
      week.push(addDays(gridStart, w * 7 + d))
    }
    weeks.push(week)
  }
  return weeks
}

export const WEEKDAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
