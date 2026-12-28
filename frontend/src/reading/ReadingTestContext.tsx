import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import * as readingTestsApi from '../api/readingTests'
import { ApiError, getAccessToken, tokenUserId } from '../api/client'
import { useAuth } from '../auth/AuthContext'
import type { ReadingTestResponse } from '../api/types'
import { latestCompletedTest } from '../lib/readingEstimate'

const REFRESH_INTERVAL_MS = 60_000

interface ReadingTestData {
  /** The newest completed test, which every estimate comes from. */
  latestTest: ReadingTestResponse | null
  /** A test that was started but not completed. There can be one next to a completed test. */
  activeTest: ReadingTestResponse | null
  /** The minutes per day last chosen, also after a retake has cleared the plan. */
  usualMinutes: number | null
  loading: boolean
  error: string | null
}

interface ReadingTestContextValue extends ReadingTestData {
  reload: () => Promise<void>
  startTest: () => Promise<ReadingTestResponse>
  completeTest: (testId: string, seconds: number, bookIds: string[]) => Promise<ReadingTestResponse>
  applyDailyPlan: (testId: string, minutes: number) => Promise<ReadingTestResponse>
}

const NOT_LOADED: ReadingTestData = {
  latestTest: null,
  activeTest: null,
  usualMinutes: null,
  loading: true,
  error: null,
}

const ReadingTestContext = createContext<ReadingTestContextValue | null>(null)

/** Whether another account signed in, here or in another tab, before `user` changed. */
function tokenBelongsToAnother(userId: string): boolean {
  const tokenUser = tokenUserId(getAccessToken())
  return tokenUser !== null && tokenUser !== userId // if unreadable, the backend decides
}

/** Shared by the nav, the Library, the Calendar and the test itself. Follows the signed-in user. */
export function ReadingTestProvider({ children }: { children: ReactNode }) {
  const userId = useAuth().user?.id ?? null
  const [state, setState] = useState({ ...NOT_LOADED, userId })
  // Reset during render, so one user's result is never shown to the next.
  if (state.userId !== userId) setState({ ...NOT_LOADED, userId })

  const latestLoad = useRef(0)
  const lastLoadAt = useRef(0)
  // Counts successful changes, so a load can tell that its result is out of date.
  const changeCount = useRef(0)

  /** Updates the state, unless the user it belongs to is no longer signed in. */
  const update = useCallback(
    (change: (prev: ReadingTestData) => Partial<ReadingTestData>) =>
      setState((prev) => (prev.userId === userId ? { ...prev, ...change(prev) } : prev)),
    [userId],
  )

  const load = useCallback(
    async (quiet: boolean) => {
      if (!userId) return
      const request = ++latestLoad.current
      lastLoadAt.current = Date.now()
      try {
        if (tokenBelongsToAnother(userId)) throw new Error('The signed-in user changed')
        let tests: ReadingTestResponse[]
        let changesBefore: number
        do {
          changesBefore = changeCount.current
          tests = (await readingTestsApi.listTests(0, 20)).content
        } while (changesBefore !== changeCount.current)
        if (request !== latestLoad.current) return
        update(() => ({
          latestTest: latestCompletedTest(tests),
          activeTest: tests.find((t) => t.status === 'IN_PROGRESS') ?? null,
          usualMinutes: tests.find((t) => t.dailyReadingMinutes != null)?.dailyReadingMinutes ?? null,
          loading: false,
          error: null,
        }))
      } catch {
        if (request !== latestLoad.current) return
        // A quiet refresh may fail unseen, unless it replaced the first load.
        update((prev) =>
          quiet && !prev.loading ? {} : { loading: false, error: 'Could not load your reading speed.' },
        )
      }
    },
    [userId, update],
  )

  const reload = useCallback(() => load(false), [load])

  useEffect(() => {
    void load(false)
  }, [load])

  // Pick up a test taken on another device when the user comes back to this window.
  useEffect(() => {
    if (!userId) return
    function handleVisibilityChange() {
      if (document.visibilityState !== 'visible') return
      if (Date.now() - lastLoadAt.current < REFRESH_INTERVAL_MS || tokenBelongsToAnother(userId!)) return
      void load(true)
    }
    document.addEventListener('visibilitychange', handleVisibilityChange)
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange)
  }, [userId, load])

  const actions = useMemo(() => {
    async function mutate(
      send: () => Promise<ReadingTestResponse>,
      apply: (test: ReadingTestResponse, prev: ReadingTestData) => Partial<ReadingTestData>,
    ): Promise<ReadingTestResponse> {
      if (!userId || tokenBelongsToAnother(userId)) {
        throw new Error('The signed-in user changed before this was saved')
      }
      try {
        const test = await send()
        changeCount.current += 1
        update((prev) => apply(test, prev))
        return test
      } catch (err) {
        // The test was started or completed elsewhere, so catch up with the backend.
        if (err instanceof ApiError && err.status === 409) await load(true)
        throw err
      }
    }

    return {
      startTest: () =>
        mutate(
          () => readingTestsApi.startTest(),
          (test) => ({ activeTest: test }),
        ),
      completeTest: (testId: string, seconds: number, bookIds: string[]) =>
        mutate(
          () => readingTestsApi.completeTest(testId, seconds, bookIds),
          (test) => ({ activeTest: null, latestTest: test }),
        ),
      applyDailyPlan: (testId: string, minutes: number) =>
        mutate(
          () => readingTestsApi.applyDailyPlan(testId, minutes),
          (test, prev) => ({
            latestTest: prev.latestTest?.id === test.id ? test : prev.latestTest,
            usualMinutes: test.dailyReadingMinutes,
          }),
        ),
    }
  }, [userId, update, load])

  const value = useMemo<ReadingTestContextValue>(() => ({ ...state, reload, ...actions }), [state, reload, actions])

  return <ReadingTestContext.Provider value={value}>{children}</ReadingTestContext.Provider>
}

export function useReadingTest(): ReadingTestContextValue {
  const context = useContext(ReadingTestContext)
  if (!context) throw new Error('useReadingTest must be used within a ReadingTestProvider')
  return context
}
