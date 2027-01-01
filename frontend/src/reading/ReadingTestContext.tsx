import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import * as readingTestsApi from '../api/readingTests'
import { ApiError, tokenBelongsToAnother } from '../api/client'
import { useAuth } from '../auth/AuthContext'
import type { ReadingTestResponse } from '../api/types'
import { latestCompletedTest } from '../lib/readingEstimate'

const REFRESH_INTERVAL_MS = 60_000

interface ReadingTestData {
  /** The newest completed test. Estimates use the reading speed it gave the user, see AuthContext. */
  latestTest: ReadingTestResponse | null
  /** A test that was started but not completed. There can be one next to a completed test. */
  activeTest: ReadingTestResponse | null
  loading: boolean
  error: string | null
}

interface ReadingTestContextValue extends ReadingTestData {
  reload: () => Promise<void>
  startTest: () => Promise<ReadingTestResponse>
  completeTest: (testId: string, seconds: number) => Promise<ReadingTestResponse>
}

const NOT_LOADED: ReadingTestData = {
  latestTest: null,
  activeTest: null,
  loading: true,
  error: null,
}

const ReadingTestContext = createContext<ReadingTestContextValue | null>(null)

/** Shared by the nav, the Library, the Calendar and the test itself. Follows the signed-in user. */
export function ReadingTestProvider({ children }: { children: ReactNode }) {
  const { user, refreshProfile, patchUser } = useAuth()
  // Only the id, as the user object is replaced whenever the profile changes.
  const userId = user?.id ?? null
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

  /** Quietly loads what may have changed elsewhere, including the speed and minutes on the user. */
  const catchUp = useCallback(async () => {
    await Promise.all([load(true), refreshProfile().catch(() => {})])
  }, [load, refreshProfile])

  useEffect(() => {
    void load(false)
  }, [load])

  // Pick up a test taken on another device when the user comes back to this window.
  useEffect(() => {
    if (!userId) return
    function handleVisibilityChange() {
      if (document.visibilityState !== 'visible') return
      if (Date.now() - lastLoadAt.current < REFRESH_INTERVAL_MS || tokenBelongsToAnother(userId!)) return
      void catchUp()
    }
    document.addEventListener('visibilitychange', handleVisibilityChange)
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange)
  }, [userId, catchUp])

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
        if (err instanceof ApiError && err.status === 409) await catchUp()
        throw err
      }
    }

    return {
      startTest: () =>
        mutate(
          () => readingTestsApi.startTest(),
          (test) => ({ activeTest: test }),
        ),
      completeTest: async (testId: string, seconds: number) => {
        const test = await mutate(
          () => readingTestsApi.completeTest(testId, seconds),
          (completed) => ({ activeTest: null, latestTest: completed }),
        )
        // The backend saved this on the user too, so there is no need to load the profile again.
        if (userId) patchUser(userId, { wordsPerMinute: test.wordsPerMinute })
        return test
      },
    }
  }, [userId, update, catchUp, patchUser])

  const value = useMemo<ReadingTestContextValue>(() => ({ ...state, reload, ...actions }), [state, reload, actions])

  return <ReadingTestContext.Provider value={value}>{children}</ReadingTestContext.Provider>
}

export function useReadingTest(): ReadingTestContextValue {
  const context = useContext(ReadingTestContext)
  if (!context) throw new Error('useReadingTest must be used within a ReadingTestProvider')
  return context
}
