/** The example reader behind every figure on the landing page. */
export const EXAMPLE_WORDS_PER_MINUTE = 300
export const DAILY_MINUTES = 30

/** Same assumption as the backend's reading test. */
export const WORDS_PER_PAGE = 300

export interface ExampleBook {
  title: string
  author: string
  pages: number
}

export const MIDDLEMARCH: ExampleBook = { title: 'Middlemarch', author: 'George Eliot', pages: 840 }
export const DRACULA: ExampleBook = { title: 'Dracula', author: 'Bram Stoker', pages: 420 }
export const PERSUASION: ExampleBook = { title: 'Persuasion', author: 'Jane Austen', pages: 250 }
export const TIME_MACHINE: ExampleBook = { title: 'The Time Machine', author: 'H. G. Wells', pages: 110 }
export const JANE_EYRE: ExampleBook = { title: 'Jane Eyre', author: 'Charlotte Brontë', pages: 510 }

export function readingMinutes(pages: number, wordsPerMinute: number): number {
  return (pages * WORDS_PER_PAGE) / wordsPerMinute
}

export function readingDays(pages: number, wordsPerMinute: number): number {
  return Math.ceil(readingMinutes(pages, wordsPerMinute) / DAILY_MINUTES)
}

export function exampleDays(book: ExampleBook): number {
  return readingDays(book.pages, EXAMPLE_WORDS_PER_MINUTE)
}
