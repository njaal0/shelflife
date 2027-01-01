import { apiFetch } from './client'
import type { PagedResponse, ReadingTestResponse } from './types'

export function startTest(): Promise<ReadingTestResponse> {
  return apiFetch('/api/reading-tests/start', { method: 'POST' })
}

export function completeTest(testId: string, sampleReadSeconds: number): Promise<ReadingTestResponse> {
  return apiFetch(`/api/reading-tests/${testId}/complete`, { method: 'POST', body: { sampleReadSeconds } })
}

export function getTest(testId: string): Promise<ReadingTestResponse> {
  return apiFetch(`/api/reading-tests/${testId}`)
}

export function listTests(page = 0, size = 20): Promise<PagedResponse<ReadingTestResponse>> {
  return apiFetch(`/api/reading-tests?page=${page}&size=${size}`)
}
