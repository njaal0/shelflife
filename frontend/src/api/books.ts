import { apiFetch } from './client'
import type {
  BookCreateRequest,
  BookRatingSummary,
  BookResponse,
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

export function updateBook(id: string, request: BookUpdateRequest): Promise<BookResponse> {
  return apiFetch(`/api/books/${id}`, { method: 'PUT', body: request })
}

export function deleteBook(id: string): Promise<void> {
  return apiFetch(`/api/books/${id}`, { method: 'DELETE' })
}

export function unscheduleBook(id: string): Promise<BookResponse> {
  return apiFetch(`/api/books/${id}/schedule`, { method: 'DELETE' })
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
