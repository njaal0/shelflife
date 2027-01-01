// Reads the library export from Goodreads, a CSV file, into books that can be imported.

import type { BookImportItem, Shelf } from '../api/types'
import { parseDateKey, toDateKey, todayKey } from './date'
import { MAX_PAGE_COUNT, parsePageCount } from './readingEstimate'

/** Far above a real export, where a thousand books with reviews take about 1 MB. */
export const MAX_FILE_BYTES = 10 * 1024 * 1024

// The backend's limits.
const MAX_TITLE_LENGTH = 500
const MAX_AUTHOR_LENGTH = 255
const MAX_AUTHORS = 50
const MAX_NOTES_LENGTH = 5000

const SHELVES = new Map<string, Shelf>([
  ['read', 'finished'],
  ['currently-reading', 'reading'],
  ['to-read', 'want-to-read'],
])

export interface GoodreadsBook extends Omit<BookImportItem, 'shelf' | 'startedAt' | 'finishedAt'> {
  /** Row in the file, where the header is row 1. */
  row: number
  /** As in the file, where it can be one the user made up. Empty when the file doesn't say. */
  exclusiveShelf: string
  /** The other shelves it is on, which are really tags. Never imported. */
  tags: string[]
  /** How often it was read. Never imported. */
  readCount: number
  dateRead?: string
  /** What was shortened or left out to make it fit, as sentences. */
  changes: string[]
}

export interface UnusableRow {
  row: number
  title: string | null
  reason: string
}

export interface GoodreadsLibrary {
  books: GoodreadsBook[]
  unusable: UnusableRow[]
}

/** The file as a whole can't be used. The message is for the user. */
export class GoodreadsFileError extends Error {}

/**
 * Splits CSV as in RFC 4180. Each row has the fields it has, whatever the header says.
 * `complete` is false when the text ends inside a quoted field, and that row is left out.
 */
export function parseCsv(text: string): { rows: string[][]; complete: boolean } {
  const rows: string[][] = []
  let row: string[] = []
  let i = text.startsWith('\uFEFF') ? 1 : 0

  while (i < text.length) {
    let field = ''
    if (text[i] === '"') {
      i += 1
      for (;;) {
        const quote = text.indexOf('"', i)
        if (quote === -1) return { rows, complete: false }
        field += text.slice(i, quote)
        i = quote + 1
        if (text[i] !== '"') break
        field += '"'
        i += 1
      }
    }
    // An unquoted field. Quotes inside one are ordinary characters, as in ="0439023480".
    const start = i
    while (i < text.length && text[i] !== ',' && text[i] !== '\n' && text[i] !== '\r') i += 1
    row.push(field + text.slice(start, i))

    if (text[i] === ',') {
      i += 1
      if (i === text.length) row.push('')
      continue
    }
    i += text.startsWith('\r\n', i) ? 2 : 1
    rows.push(row)
    row = []
  }
  if (row.length > 0) rows.push(row)
  return { rows, complete: true }
}

/** Reads the chosen file as text, and turns down anything that can't be a CSV file. */
export async function readGoodreadsFile(file: File): Promise<string> {
  if (file.size > MAX_FILE_BYTES) {
    throw new GoodreadsFileError(
      `That file is larger than ${MAX_FILE_BYTES / 1024 / 1024} MB, which is too large for a Goodreads export. Check that you chose the right one.`,
    )
  }
  const bytes = new Uint8Array(await file.arrayBuffer())
  let text: string | null = null
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    // Not UTF-8, which Goodreads always uses.
  }
  if (text === null || text.includes('\0')) {
    throw new GoodreadsFileError(
      'That is not a CSV file we can read. Choose the file exactly as Goodreads gave it to you, not a copy saved by a spreadsheet program.',
    )
  }
  return text
}

/** Throws a GoodreadsFileError when there is nothing to import in the text. */
export function parseGoodreads(text: string): GoodreadsLibrary {
  if (text.replace('\uFEFF', '').trim() === '') throw new GoodreadsFileError('That file is empty.')

  const { rows, complete } = parseCsv(text)
  const columns = new Map<string, number>()
  rows[0]?.forEach((name, index) => {
    const key = name.trim().toLowerCase()
    if (!columns.has(key)) columns.set(key, index)
  })
  if (!columns.has('title')) {
    throw new GoodreadsFileError(
      'That doesn’t look like a Goodreads export, as it has no Title column. Choose the CSV file you exported from Goodreads.',
    )
  }
  // Importing the rest could quietly miss most of the books.
  if (!complete) {
    throw new GoodreadsFileError('That file is cut off partway through a book. Export it from Goodreads again.')
  }

  const books: GoodreadsBook[] = []
  const unusable: UnusableRow[] = []
  rows.forEach((fields, index) => {
    if (index === 0 || fields.every((field) => field.trim() === '')) return
    const row = index + 1
    const value = (column: string) => fields[columns.get(column.toLowerCase()) ?? -1]?.trim() ?? ''
    const title = collapseSpaces(value('Title'))
    if (fields.slice(rows[0].length).some((field) => field.trim() !== '')) {
      const reason = 'It has more values than the file has columns, so they can’t be told apart.'
      unusable.push({ row, title: title || null, reason })
    } else if (!title) {
      unusable.push({ row, title: null, reason: 'It has no title.' })
    } else {
      books.push(toBook(row, title, value))
    }
  })
  if (books.length === 0 && unusable.length === 0) throw new GoodreadsFileError('That file has no books in it.')
  return { books, unusable }
}

function toBook(row: number, title: string, value: (column: string) => string): GoodreadsBook {
  const changes: string[] = []

  function shortened(text: string, max: number, what: string): string {
    if (text.length <= max) return text
    changes.push(`${what} shortened to ${max.toLocaleString('en-GB')} characters.`)
    return shorten(text, max)
  }

  function readDate(column: string): string | undefined {
    const text = value(column)
    const date = parseDate(text)
    if (text && !date) changes.push(`${column} “${shorten(text, 40)}” is not a possible date, so it is left out.`)
    return date ?? undefined
  }

  const isbns = [value('ISBN13'), value('ISBN')].map((text) => text.replace(/[="\s-]/g, '').toUpperCase())
  const isbn = isbns.find((text) => /^(\d{13}|\d{9}[\dX])$/.test(text))
  if (!isbn && isbns.some((text) => text !== '')) changes.push('The ISBN is not valid, so it is left out.')

  const pages = value('Number of Pages')
  const pageCount = parsePageCount(pages) ?? undefined
  if (pages && pages !== '0' && !pageCount) {
    changes.push(`The number of pages is not from 1 to ${MAX_PAGE_COUNT.toLocaleString('en-GB')}, so it is left out.`)
  }

  const rating = Number(value('My Rating'))
  const { text: review, images: reviewImages } = htmlToText(value('My Review'))
  const { text: privateNotes, images: notesImages } = htmlToText(value('Private Notes'))
  const images = reviewImages + notesImages
  if (images > 0) {
    changes.push(images === 1 ? 'An image in your review or notes is left out.' : `${images} images in your review or notes are left out.`)
  }
  const notes = review && privateNotes ? `${review}\n\nPrivate notes: ${privateNotes}` : review || privateNotes

  const authors = readAuthors(value('Author'), value('Additional Authors'))
  if (authors.length > MAX_AUTHORS) {
    changes.push(`Only the first ${MAX_AUTHORS} of its ${authors.length} authors are kept.`)
  }

  const exclusiveShelf = value('Exclusive Shelf').toLowerCase()
  const tags = value('Bookshelves').split(',').map((name) => collapseSpaces(name).toLowerCase())

  return {
    row,
    title: shortened(title, MAX_TITLE_LENGTH, 'The title is'),
    authors: authors.slice(0, MAX_AUTHORS).map((author) =>
      shortened(author, MAX_AUTHOR_LENGTH, 'The name of an author is'),
    ),
    isbn,
    rating: Number.isInteger(rating) && rating >= 1 && rating <= 5 ? rating : undefined, // 0 is not rated
    notes: shortened(notes, MAX_NOTES_LENGTH, 'Your review and notes are') || undefined,
    pageCount,
    exclusiveShelf,
    // The main shelf can be listed among them.
    tags: [...new Set(tags)].filter((name) => name && name !== exclusiveShelf && !SHELVES.has(name)),
    readCount: Number(value('Read Count')) || 0,
    dateRead: readDate('Date Read'),
    addedAt: readDate('Date Added'),
    changes,
  }
}

/** The shelf that matches one on Goodreads, or null for one the user made up. */
export function matchingShelf(exclusiveShelf: string): Shelf | null {
  return SHELVES.get(exclusiveShelf) ?? null
}

/** The book as the backend wants it. Goodreads doesn't export when it was started. */
export function toImportItem(book: GoodreadsBook, shelf: Shelf): BookImportItem {
  const { title, authors, isbn, rating, notes, pageCount, dateRead, addedAt } = book
  const finishedAt = shelf === 'finished' ? dateRead : undefined
  return { title, authors, isbn, shelf, rating, notes, pageCount, finishedAt, addedAt }
}

function collapseSpaces(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

function shorten(text: string, max: number): string {
  if (text.length <= max) return text
  // Without half of a character that takes two, such as an emoji.
  return `${text.slice(0, max - 1).replace(/[\uD800-\uDBFF]$/, '').trimEnd()}…`
}

function readAuthors(author: string, additional: string): string[] {
  const names = [author]
  for (const part of additional.split(',')) {
    // The comma in "Martin Luther King, Jr." doesn't start another name.
    if (/^\s*(jr|sr|ii|iii|iv)\.?\s*$/i.test(part) && names.length > 1) names[names.length - 1] += `, ${part.trim()}`
    else names.push(part)
  }
  return [...new Set(names.map(collapseSpaces).filter((name) => name !== ''))]
}

/** From yyyy/mm/dd. Null when there is no such day, or it is still to come. */
function parseDate(text: string): string | null {
  const match = /^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/.exec(text)
  if (!match) return null
  const key = `${match[1]}-${match[2].padStart(2, '0')}-${match[3].padStart(2, '0')}`
  // A day that doesn't exist, such as 31 February, turns into another one.
  return key >= '1900' && key <= todayKey() && toDateKey(parseDateKey(key)) === key ? key : null
}

/** What reviews can be marked up with, including the "spoiler" of Goodreads. */
const TAG_NAMES =
  'a|b|big|blockquote|br|center|cite|code|dd|del|div|dl|dt|em|font|h[1-6]|hr|i|img|ins|li|ol|p|pre|q|s|small|span|' +
  'spoiler|strike|strong|sub|sup|table|tbody|td|th|thead|tr|tt|u|ul'
const ATTRIBUTE = String.raw`\s+[\w:-]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'<>]+)`
/** A comment or a tag. Otherwise a "<" alone, as in "<3", "<The Hobbit>" and "<A Room with a View>". */
const MARKUP = new RegExp(String.raw`<!--[\s\S]*?-->|</?(?:${TAG_NAMES})(?:${ATTRIBUTE})*\s*/?>|<`, 'gi')

/** Only ever gives text. The parsed document is inert: it runs no scripts and loads nothing. */
function htmlToText(html: string): { text: string; images: number } {
  let text = html
  let images = 0
  if (/[<&]/.test(html)) {
    const markup = html
      .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
      .replace(MARKUP, (match) => (match === '<' ? '&lt;' : match)) // it would otherwise swallow what follows
      .replace(/<br\s*\/?>(\r?\n)?/gi, '\n')
      .replace(/<\/(p|div|blockquote|h[1-6]|ul|ol)\s*>/gi, '\n\n')
      .replace(/<\/li\s*>/gi, '\n')
    const { body } = new DOMParser().parseFromString(markup, 'text/html')
    images = body.querySelectorAll('img').length
    body.querySelectorAll('a[href]').forEach((link) => {
      link.textContent = linkToText(link.textContent ?? '', link.getAttribute('href') ?? '')
    })
    text = body.textContent ?? ''
  }
  text = text
    .replace(/\r\n?/g, '\n')
    .replace(/[^\S\n]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  return { text, images }
}

/** The text of a link with its address after it, unless the text is the address, perhaps cut short. */
function linkToText(text: string, href: string): string {
  let address = href.trim()
  try {
    const url = new URL(address, 'https://www.goodreads.com') // links within Goodreads can be relative
    if (!address || !/^(https?|mailto):$/.test(url.protocol)) return text
    if (!/^(https?|mailto):\S+$/i.test(address)) address = url.href
  } catch {
    return text
  }
  address = address.replace(/^mailto:/i, '')
  const label = text.trim()
  const shown = label.replace(/(\.{3}|…)$/, '')
  const forms = [address, address.replace(/^https?:\/\//i, ''), address.replace(/^https?:\/\/www\./i, '')]
  // The dot tells "goodreads.com" from a word such as "good".
  const isAddress = !shown || (shown.includes('.') && forms.some((form) => form.startsWith(shown)))
  return text.replace(label, () => (isAddress ? address : `${label} (${address})`))
}
