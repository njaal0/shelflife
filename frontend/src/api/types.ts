// Mirrors the DTOs in docs/frontend-handoff.md — keep in sync with the backend.

export type Shelf = 'reading' | 'finished' | 'want-to-read'

export interface ErrorResponse {
  code: string
  message: string
  timestamp: string
  validationErrors: Record<string, string> | null
}

export interface AuthResponse {
  accessToken: string
  refreshToken: string
  tokenType: string
  expiresInSeconds: number
}

export interface RegisterRequest {
  email: string
  password: string
  displayName?: string
}

export interface LoginRequest {
  email: string
  password: string
}

export interface UserResponse {
  id: string
  email: string | null
  displayName: string | null
  createdAt: string | null
  updatedAt: string | null
  lastLoginAt: string | null
  totalBooks: number
}

export interface UserUpdateRequest {
  email?: string
  displayName?: string
}

export interface BookResponse {
  id: string
  userId: string
  googleBookId: string | null
  isbn: string | null
  title: string
  authors: string[] | null
  coverImageUrl: string | null
  shelf: Shelf
  rating: number | null
  notes: string | null
  startedAt: string | null
  finishedAt: string | null
  createdAt: string | null
}

export interface BookCreateRequest {
  googleBookId?: string
  isbn?: string
  title: string
  authors?: string[]
  coverImageUrl?: string
  shelf: Shelf
  rating?: number
  notes?: string
  startedAt?: string
  finishedAt?: string
}

export interface BookUpdateRequest {
  isbn?: string
  shelf?: Shelf
  rating?: number
  notes?: string
  startedAt?: string
  finishedAt?: string
}

export interface BookSearchResult {
  googleBookId: string | null
  isbn: string | null
  title: string
  authors: string[] | null
  coverImageUrl: string | null
  publisher: string | null
  publishedDate: string | null
}

export interface BookRatingSummary {
  googleBookId: string
  averageRating: number | null
  ratingCount: number
  // Java serializes Map<Integer, Long> keys as strings: "1".."5".
  distribution: Record<string, number>
}

export interface PagedResponse<T> {
  content: T[]
  page: number
  size: number
  totalElements: number
  totalPages: number
}

export type ReadingTestStatus = 'DRAFT' | 'IN_PROGRESS' | 'SUBMITTED' | 'SCORED'

export interface ReadingTestBookPlanResponse {
  bookEntryId: string
  title: string
  pageCount: number | null
  estimatedHours: number | null
  estimatedDays: number | null
  estimatedDaysAtDailyReading: number | null
  isPageCountEstimate: boolean
}

export interface ReadingTestResponse {
  id: string
  status: ReadingTestStatus
  promptText: string | null
  promptWordCount: number | null
  sampleReadSeconds: number | null
  wordsPerMinute: number | null
  selectedBookEntryIds: string[]
  bookPlans: ReadingTestBookPlanResponse[]
  totalEstimatedHours: number | null
  totalEstimatedDays: number | null
  totalEstimatedDurationDays: number | null
  totalEstimatedDurationHours: number | null
  dailyReadingMinutes: number | null
  totalEstimatedDaysAtDailyReading: number | null
  startedAt: string | null
  submittedAt: string | null
  createdAt: string | null
  updatedAt: string | null
}
