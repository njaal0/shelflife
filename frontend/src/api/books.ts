import { apiFetch } from './client'
import type {
  BookCreateRequest,
  BookImportItem,
  BookImportResponse,
  BookRatingSummary,
  BookReadingDatesRequest,
  BookResponse,
  BookScheduleRequest,
  BookSearchResult,
  BookUpdateRequest,
  PagedResponse,
  Shelf,
} from './types'

export function getAllShelves(page = 0, size = 20): Promise<PagedResponse<BookResponse>> {
  return apiFetch(`/api/shelves?page=${page}&size=${size}`)
}

export function getShelf(shelf: Shelf, page = 0, size = 20): Promise<PagedResponse<BookResponse>> {
  return apiFetch(`/api/shelves/${shelf}?page=${page}&size=${size}`)
}

export function getBook(id: string): Promise<BookResponse> {
  return apiFetch(`/api/books/${id}`)
}

export function createBook(request: BookCreateRequest): Promise<BookResponse> {
  return apiFetch('/api/books', { method: 'POST', body: request })
}

/** Adds 1 to 200 books. Ones already in the library are left as they are. */
export function importBooks(books: BookImportItem[]): Promise<BookImportResponse> {
  return apiFetch('/api/books/import', { method: 'POST', body: { books } })
}

export function updateBook(id: string, request: BookUpdateRequest): Promise<BookResponse> {
  return apiFetch(`/api/books/${id}`, { method: 'PUT', body: request })
}

export function clearRating(id: string): Promise<BookResponse> {
  return apiFetch(`/api/books/${id}/rating`, { method: 'DELETE' })
}

export function lookUpPageCount(id: string): Promise<BookResponse> {
  return apiFetch(`/api/books/${id}/page-count/lookup`, { method: 'POST' })
}

export function deleteBook(id: string): Promise<void> {
  return apiFetch(`/api/books/${id}`, { method: 'DELETE' })
}

/** Sets the planned dates. */
export function scheduleBook(id: string, request: BookScheduleRequest): Promise<BookResponse> {
  return apiFetch(`/api/books/${id}/schedule`, { method: 'PUT', body: request })
}

/** Clears the planned dates. */
export function unscheduleBook(id: string): Promise<BookResponse> {
  return apiFetch(`/api/books/${id}/schedule`, { method: 'DELETE' })
}

/** Sets the actual dates. */
export function setReadingDates(id: string, request: BookReadingDatesRequest): Promise<BookResponse> {
  return apiFetch(`/api/books/${id}/reading-dates`, { method: 'PUT', body: request })
}

export function searchBooks(query: {
  title?: string
  author?: string
  publisher?: string
  year?: string
  isbn?: string
}): Promise<BookSearchResult[]> {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(query)) {
    if (value) params.set(key, value)
  }
  return apiFetch(`/api/books/search?${params.toString()}`, { auth: false })
}

export function getRatingSummary(googleBookId: string): Promise<BookRatingSummary> {
  return apiFetch(`/api/books/${googleBookId}/ratings`, { auth: false })
}
