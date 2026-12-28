import type { BookResponse } from '../api/types'

/** Number of `.cloth-N` tones defined in library.css. */
const CLOTH_COUNT = 6

/** Spine heights in px. The tallest must match --spine-max in library.css. */
const SPINE_HEIGHTS = [254, 267, 260, 274, 263]
const SPINE_MAX_HEIGHT = 280
const LONG_TITLE_LENGTH = 40
/** Beyond this the title needs the whole spine; the author is still in the label and the panel. */
const TITLE_ONLY_LENGTH = 150

const NAME_SUFFIXES = new Set(['jr', 'sr', 'ii', 'iii', 'iv', 'phd', 'md'])
const NAME_PARTICLES = new Set(['le', 'la', 'de', 'du', 'del', 'della', 'di', 'da', 'van', 'von', 'der', 'den', 'ten'])

/** FNV-1a: small, stable between visits, and spreads similar strings well. */
function hash(text: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h = Math.imul(h ^ text.charCodeAt(i), 0x01000193)
  }
  return (h ^ (h >>> 15)) >>> 0
}

function firstAuthor(book: BookResponse): string {
  return book.authors?.find((a) => a.trim())?.trim() ?? ''
}

/** Same author, same cloth, so a series reads as one set. */
export function clothClass(book: BookResponse): string {
  const key = (firstAuthor(book) || book.title).trim().toLowerCase()
  return `cloth-${hash(key) % CLOTH_COUNT}`
}

/** Long titles get the full height, so they need fewer lines. */
export function spineHeight(book: BookResponse): number {
  if (book.title.length > LONG_TITLE_LENGTH) return SPINE_MAX_HEIGHT
  return SPINE_HEIGHTS[hash(book.id) % SPINE_HEIGHTS.length]
}

/** The first author's surname: "Ursula K. Le Guin" gives "Le Guin". Empty when unknown. */
function authorSurname(book: BookResponse): string {
  const bare = (word: string) => word.toLowerCase().replace(/[.,]/g, '')
  const [beforeComma, afterComma] = firstAuthor(book).split(',')
  // "Herbert, Frank" is surname-first; "Vonnegut, Jr." is not.
  if (afterComma?.trim() && !NAME_SUFFIXES.has(bare(afterComma.trim()))) return beforeComma.trim()

  const words = beforeComma.trim().split(/\s+/)
  while (words.length > 1 && NAME_SUFFIXES.has(bare(words[words.length - 1]))) words.pop()
  let start = words.length - 1
  while (start > 1 && NAME_PARTICLES.has(bare(words[start - 1]))) start--
  return words.slice(start).join(' ')
}

/** The surname to print under the title, or empty when the title needs the room. */
export function spineAuthor(book: BookResponse): string {
  return book.title.length > TITLE_ONLY_LENGTH ? '' : authorSurname(book)
}

export function spineLabel(book: BookResponse): string {
  const authors = book.authors?.filter((a) => a.trim()).join(', ')
  return authors ? `${book.title} by ${authors}` : book.title
}

/** DOM id of a book's spine, used to return focus to it. */
export function spineId(bookId: string): string {
  return `spine-${bookId}`
}
