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

export interface PasswordResetConfirmRequest {
  token: string
  newPassword: string
}

export interface PasswordChangeRequest {
  currentPassword: string
  newPassword: string
}

export interface UserResponse {
  id: string
  email: string | null
  displayName: string | null
  createdAt: string | null
  updatedAt: string | null
  lastLoginAt: string | null
  totalBooks: number
  /** From the latest completed reading test. */
  wordsPerMinute: number | null
  dailyReadingMinutes: number | null
}

export interface UserUpdateRequest {
  email?: string
  /** Required when `email` differs from the saved one. */
  currentPassword?: string
  displayName?: string
  dailyReadingMinutes?: number
}

export interface BookResponse {
  id: string
  userId: string
  googleBookId: string | null
  isbn: string | null
  title: string
  authors: string[] | null
  coverImageUrl: string | null
  pageCount: number | null
  shelf: Shelf
  rating: number | null
  notes: string | null
  /** The plan. Separate from the actual dates below, which only the user's own reading sets. */
  plannedStart: string | null
  plannedFinish: string | null
  /** The last page read, from 0. Can be above `pageCount` when that was corrected later. */
  currentPage: number | null
  startedAt: string | null
  finishedAt: string | null
  createdAt: string | null
}

/** Both dates are set exactly as sent, so null clears one. */
export interface BookScheduleRequest {
  plannedStart: string | null
  plannedFinish: string | null
}

/** Both dates are set exactly as sent, so null clears one. */
export interface BookReadingDatesRequest {
  startedAt: string | null
  finishedAt: string | null
}

export interface BookCreateRequest {
  googleBookId?: string
  isbn?: string
  title: string
  authors?: string[]
  coverImageUrl?: string
  pageCount?: number
  shelf: Shelf
  rating?: number
  notes?: string
  startedAt?: string
  finishedAt?: string
}

/** One book of an import, which has dates and a shelf but nothing from Google Books. */
export interface BookImportItem {
  title: string
  authors?: string[]
  isbn?: string
  shelf: Shelf
  rating?: number
  notes?: string
  pageCount?: number
  startedAt?: string
  finishedAt?: string
  addedAt?: string
}

export interface BookImportResult {
  /** Position of the book in the request. */
  index: number
  status: 'CREATED' | 'DUPLICATE' | 'INVALID'
  message: string | null
  /** Only for CREATED. */
  book: BookResponse | null
}

export interface BookImportResponse {
  results: BookImportResult[]
}

export interface BookUpdateRequest {
  isbn?: string
  pageCount?: number
  currentPage?: number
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
  pageCount: number | null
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

/** Leaves out the estimates the backend stores with a test, as lib/readingEstimate.ts makes them for any book. */
export interface ReadingTestResponse {
  id: string
  status: ReadingTestStatus
  promptText: string | null
  promptWordCount: number | null
  sampleReadSeconds: number | null
  wordsPerMinute: number | null
  startedAt: string | null
  submittedAt: string | null
  createdAt: string | null
  updatedAt: string | null
}
