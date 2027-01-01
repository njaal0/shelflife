// Writes files the way Goodreads does.

export const GOODREADS_COLUMNS = [
  'Book Id', 'Title', 'Author', 'Author l-f', 'Additional Authors', 'ISBN', 'ISBN13', 'My Rating', 'Average Rating',
  'Publisher', 'Binding', 'Number of Pages', 'Year Published', 'Original Publication Year', 'Date Read', 'Date Added',
  'Bookshelves', 'Bookshelves with positions', 'Exclusive Shelf', 'My Review', 'Spoiler', 'Private Notes', 'Read Count',
  'Owned Copies',
]

const quoted = (value: string) => (/[,"\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value)

export function goodreadsCsv(
  books: Array<Record<string, string>>,
  { columns = GOODREADS_COLUMNS, eol = '\n' }: { columns?: string[]; eol?: string } = {},
): string {
  const rows = books.map((book) =>
    columns
      // ISBNs are written as formulas and without quotes around them, as in ="0439023480".
      .map((column) => (column.startsWith('ISBN') ? `="${book[column] ?? ''}"` : quoted(book[column] ?? '')))
      .join(','),
  )
  return [columns.join(','), ...rows].join(eol) + eol
}
