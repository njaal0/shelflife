import { beforeEach, describe, expect, it, vi } from 'vitest'
import { GOODREADS_COLUMNS, goodreadsCsv } from '../test/goodreadsCsv'
import { MAX_FILE_BYTES, matchingShelf, parseCsv, parseGoodreads, readGoodreadsFile, toImportItem } from './goodreads'

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2027, 0, 1, 12))
})

/** The only book in a file with these values, where the rest are blank. */
function read(values: Record<string, string>) {
  const { books, unusable } = parseGoodreads(goodreadsCsv([{ Title: 'T', 'Exclusive Shelf': 'read', ...values }]))
  expect(unusable).toEqual([])
  expect(books).toHaveLength(1)
  return books[0]
}

describe('parseCsv', () => {
  it.each([
    ['commas, doubled quotes and line breaks in quotes', 'a,"b, ""c""\r\nd",e\r\n', [['a', 'b, "c"\r\nd', 'e']]],
    ['LF', 'a,b\nc,d\n', [['a', 'b'], ['c', 'd']]],
    ['CRLF', 'a,b\r\nc,d\r\n', [['a', 'b'], ['c', 'd']]],
    ['CR alone', 'a\rb', [['a'], ['b']]],
    ['a byte order mark before a quoted field', '\uFEFF"a",b', [['a', 'b']]],
    ['no line break at the end', 'a\nb', [['a'], ['b']]],
    ['empty fields, also at the end of a line and of the file', ',,\n"",b,', [['', '', ''], ['', 'b', '']]],
    ['quotes inside an unquoted field', '="0439023480",="",5" wide', [['="0439023480"', '=""', '5" wide']]],
    ['only quotes in quotes', '""""', [['"']]],
    ['nothing', '', []],
  ])('handles %s', (_, text, rows) => {
    expect(parseCsv(text)).toEqual({ rows, complete: true })
  })

  it('tells when the text ends inside quotes', () => {
    expect(parseCsv('a\n"b\nc')).toEqual({ rows: [['a']], complete: false })
    expect(parseCsv('a\n"b""')).toEqual({ rows: [['a']], complete: false })
  })
})

describe('parseGoodreads', () => {
  it.each(['\n', '\r\n'])('reads a realistic export with %j line ends and a byte order mark', (eol) => {
    const csv = goodreadsCsv(
      [
        {
          'Book Id': '2767052', Title: 'The Hunger Games (The Hunger Games, #1)', Author: 'Suzanne  Collins',
          'Author l-f': 'Collins, Suzanne', ISBN: '0439023483', ISBN13: '9780439023481', 'My Rating': '5',
          'Average Rating': '4.34', 'Number of Pages': '374', 'Date Read': '2024/03/22', 'Date Added': '2024/01/05',
          'Exclusive Shelf': 'read', 'My Review': 'Tense, "gripping".<br/><br/>Would read again.', 'Read Count': '1',
        },
        {
          Title: 'Good Omens', Author: 'Terry Pratchett', 'Additional Authors': 'Neil   Gaiman, Terry Pratchett',
          'My Rating': '0', 'Date Added': '2025/12/31', 'Exclusive Shelf': 'currently-reading',
        },
        { Title: 'Кобзар', Author: 'Тарас Шевченко', 'Exclusive Shelf': 'did-not-finish' },
      ],
      { eol },
    )
    const { books, unusable } = parseGoodreads(`\uFEFF${csv}`)
    expect(unusable).toEqual([])
    expect(books.map((book) => [book.row, book.exclusiveShelf, book.changes])).toEqual([
      [2, 'read', []], [3, 'currently-reading', []], [4, 'did-not-finish', []],
    ])
    expect(JSON.parse(JSON.stringify(toImportItem(books[0], 'finished')))).toEqual({
      title: 'The Hunger Games (The Hunger Games, #1)', authors: ['Suzanne Collins'], isbn: '9780439023481',
      shelf: 'finished', rating: 5, notes: 'Tense, "gripping".\n\nWould read again.', pageCount: 374,
      finishedAt: '2024-03-22', addedAt: '2024-01-05',
    })
    expect(JSON.parse(JSON.stringify(toImportItem(books[1], 'reading')))).toEqual({
      title: 'Good Omens', authors: ['Terry Pratchett', 'Neil Gaiman'], shelf: 'reading', addedAt: '2025-12-31',
    })
    expect(books[2].title).toBe('Кобзар')
  })

  it('finds columns by name, in any order, and copes with missing ones', () => {
    const columns = ['Exclusive Shelf', 'title', 'Date Added']
    const csv = goodreadsCsv([{ 'Exclusive Shelf': 'to-read', title: 'Dune', 'Date Added': '2024/1/5' }], { columns })
    expect(parseGoodreads(csv).books[0]).toMatchObject({
      title: 'Dune', authors: [], exclusiveShelf: 'to-read', addedAt: '2024-01-05', changes: [],
    })
    expect(parseGoodreads('Title,Author\nDune,Frank Herbert\n').books[0].exclusiveShelf).toBe('')
  })

  it('matches only the three shelves of Goodreads, and never guesses', () => {
    expect(['read', 'currently-reading', 'to-read', 'did-not-finish', '', 'constructor'].map(matchingShelf)).toEqual([
      'finished', 'reading', 'want-to-read', null, null, null,
    ])
  })

  it('gives a finish date to finished books only', () => {
    const book = read({ 'Date Read': '2024/03/22' })
    expect(toImportItem(book, 'finished')).toMatchObject({ finishedAt: '2024-03-22' })
    expect(toImportItem(book, 'want-to-read').finishedAt).toBeUndefined()
    expect(toImportItem(book, 'finished').startedAt).toBeUndefined()
  })

  it.each([
    ['0439023483', '9780439023481', '9780439023481'],
    ['043902348x', '', '043902348X'],
    ['0439023483', '9.78044E+12', '0439023483'],
    ['', '', undefined],
  ])('takes ISBN %j and ISBN13 %j as %j', (isbn, isbn13, expected) => {
    expect(read({ ISBN: isbn, ISBN13: isbn13 })).toMatchObject({ isbn: expected, changes: [] })
  })

  it('leaves out an ISBN that is not valid, and says so', () => {
    expect(read({ ISBN: '12345' })).toMatchObject({ isbn: undefined, changes: ['The ISBN is not valid, so it is left out.'] })
  })

  it.each([['0', undefined], ['', undefined], ['1', 1], ['5', 5], ['6', undefined], ['x', undefined]])(
    'takes rating %j as %j',
    (rating, expected) => expect(read({ 'My Rating': rating }).rating).toBe(expected),
  )

  it.each([['', undefined, 0], ['0', undefined, 0], ['374', 374, 0], ['50001', undefined, 1], ['many', undefined, 1]])(
    'takes %j pages as %j',
    (pages, expected, changes) => {
      const book = read({ 'Number of Pages': pages })
      expect(book.pageCount).toBe(expected)
      expect(book.changes).toHaveLength(changes)
    },
  )

  it.each(['2024/02/31', '2023/02/29', '2024/13/01', '2024/00/10', '0000/00/00', '22/03/2024', '2027/01/02', 'soon'])(
    'leaves out the impossible date %s, and says so',
    (date) => {
      const book = read({ 'Date Read': date })
      expect(book.dateRead).toBeUndefined()
      expect(book.changes).toEqual([`Date Read “${date}” is not a possible date, so it is left out.`])
    },
  )

  it('accepts a leap day and today', () => {
    expect(read({ 'Date Read': '2024/02/29', 'Date Added': '2027/01/01' })).toMatchObject({
      dateRead: '2024-02-29', addedAt: '2027-01-01', changes: [],
    })
  })

  it('keeps a name suffix with its name', () => {
    expect(read({ Author: 'A', 'Additional Authors': 'Martin Luther King, Jr., , Coretta  Scott King' }).authors).toEqual([
      'A', 'Martin Luther King, Jr.', 'Coretta Scott King',
    ])
  })

  it('keeps the first 50 authors, as the backend refuses more, and says so', () => {
    const others = (count: number) => Array.from({ length: count }, (_, index) => `Author ${index}`).join(', ')
    expect(read({ Author: 'A', 'Additional Authors': others(49) })).toMatchObject({ changes: [] })
    const book = read({ Author: 'A', 'Additional Authors': others(60) })
    expect(book.authors).toHaveLength(50)
    expect(book.authors?.[0]).toBe('A')
    expect(book.changes).toEqual(['Only the first 50 of its 61 authors are kept.'])
  })

  it.each([
    ['one<br>two<br />three', 'one\ntwo\nthree'],
    ['one<br/>\ntwo', 'one\ntwo'],
    ['<p>one</p><p>two</p>', 'one\n\ntwo'],
    ['<b>Bold</b> &amp; <i>free</i> &quot;x&quot;', 'Bold & free "x"'],
    ['I <3 this, as 1 < 2 and a <b', 'I <3 this, as 1 < 2 and a <b'],
    ['a<script>window.hacked = true</script><style>p{}</style>b', 'ab'],
    ['<img src=x onerror="window.hacked = true">safe<a href="javascript:window.hacked = true"> link</a>', 'safe link'],
    ['&lt;script&gt;', '<script>'],
    ['a<!-- hidden -->b', 'ab'],
    ['Good <script> chapter, and <i>more</i>', 'Good <script> chapter, and more'],
    ['I loved <The Hobbit> and <i>Emma</i>', 'I loved <The Hobbit> and Emma'],
    ['<A Room with a View>, <I, Robot> and <Emma>', '<A Room with a View>, <I, Robot> and <Emma>'],
    ['<spoiler>He dies</spoiler>', 'He dies'],
    ['<font color="red" size=2>Red</font><hr/><span class=\'x>y\'>!</span>', 'Red!'],
    ['See <a href="https://a.test/x?a=1&amp;b=2" rel="nofollow">my blog</a>.', 'See my blog (https://a.test/x?a=1&b=2).'],
    ['<a href="https://a.test/long/path">https://a.test/lo...</a>', 'https://a.test/long/path'],
    ['<a href="http://www.a.test/b">www.a.test/b</a>', 'http://www.a.test/b'],
    ['<a href="https://goodreads.com/x">good</a>', 'good (https://goodreads.com/x)'],
    ['<a href="/book/show/1">Dune</a>', 'Dune (https://www.goodreads.com/book/show/1)'],
    ['<a href="mailto:a@b.test">write</a> <a href="">x</a> <a name="y">z</a>', 'write (a@b.test) x z'],
    ['<a href="https://a.test/$&"><img src="x.png"></a>', 'https://a.test/$&'],
  ])('turns the review %j into plain text', (review, expected) => {
    expect(read({ 'My Review': review }).notes).toBe(expected)
    expect(window).not.toHaveProperty('hacked')
  })

  it('says so when an image is left out', () => {
    expect(read({ 'My Review': 'Look: <img src="a.png" alt="x">' })).toMatchObject({
      notes: 'Look:', changes: ['An image in your review or notes is left out.'],
    })
    expect(read({ 'My Review': '<img src=a><img src=b>', 'Private Notes': '<img src=c>' })).toMatchObject({
      notes: undefined, changes: ['3 images in your review or notes are left out.'],
    })
  })

  it('tells tags from the main shelf, and keeps the read count', () => {
    const shelves = { 'Exclusive Shelf': 'did-not-finish', Bookshelves: 'favorites, did-not-finish, to-read,  Sci-Fi, favorites' }
    expect(read({ ...shelves, 'Read Count': '3' })).toMatchObject({ tags: ['favorites', 'sci-fi'], readCount: 3 })
    expect(read({ Bookshelves: '', 'Read Count': '' })).toMatchObject({ tags: [], readCount: 0 })
  })

  it('joins the review and the private notes', () => {
    expect(read({ 'My Review': 'Good.', 'Private Notes': 'From Ada' }).notes).toBe('Good.\n\nPrivate notes: From Ada')
    expect(read({ 'Private Notes': 'From Ada' }).notes).toBe('From Ada')
    expect(read({}).notes).toBeUndefined()
  })

  it('shortens what is too long, without splitting an emoji, and says so', () => {
    const book = read({
      Title: 'T'.repeat(501), Author: 'A'.repeat(256), 'My Review': `${'n'.repeat(4998)}😀😀`,
    })
    expect(book.title).toBe(`${'T'.repeat(499)}…`)
    expect(book.authors).toEqual([`${'A'.repeat(254)}…`])
    expect(book.notes).toBe(`${'n'.repeat(4998)}…`)
    expect(book.changes).toEqual([
      'The title is shortened to 500 characters.',
      'The name of an author is shortened to 255 characters.',
      'Your review and notes are shortened to 5,000 characters.',
    ])
  })

  it('leaves text at exactly the limits alone', () => {
    const book = read({ Title: 'T'.repeat(500), Author: 'A'.repeat(255), 'My Review': 'n'.repeat(5000) })
    expect(book.notes).toHaveLength(5000)
    expect(book.changes).toEqual([])
  })

  it('lists rows it can’t use by their number, and skips blank ones', () => {
    const { books, unusable } = parseGoodreads('Title,Author\nDune,Frank Herbert\n,Nobody\n\n,\nA, B,C\nEmma\n')
    expect(books.map((book) => [book.row, book.title])).toEqual([[2, 'Dune'], [7, 'Emma']])
    expect(unusable).toEqual([
      { row: 3, title: null, reason: 'It has no title.' },
      { row: 6, title: 'A', reason: expect.stringContaining('more values') },
    ])
  })

  it.each([
    ['', 'empty'],
    ['\uFEFF \n', 'empty'],
    ['{"books": []}', 'no Title column'],
    ['Name,Author\nDune,Herbert\n', 'no Title column'],
    [`${GOODREADS_COLUMNS.join(',')}\n`, 'no books'],
    ['Title,Author\nDune,Herbert\nEmma,"Jane Au', 'cut off'],
  ])('turns down the file %j', (text, message) => {
    expect(() => parseGoodreads(text)).toThrow(message)
  })

  it('reads a large library', () => {
    const row = { Title: 'A, "B"', Author: 'C', 'Exclusive Shelf': 'read', 'My Review': 'Long, "very" long.\n'.repeat(20) }
    expect(parseGoodreads(goodreadsCsv(Array(3000).fill(row))).books).toHaveLength(3000)
  })
})

describe('readGoodreadsFile', () => {
  it('reads UTF-8 text', async () => {
    expect(await readGoodreadsFile(new File(['Title\nÆon'], 'a.csv'))).toBe('Title\nÆon')
  })

  it.each([
    ['a spreadsheet', new Uint8Array([0x50, 0x4b, 3, 4, 0, 0])],
    ['another encoding', new Uint8Array([0x54, 0xe6, 0x6f])],
  ])('turns down %s', async (_, bytes) => {
    await expect(readGoodreadsFile(new File([bytes], 'a.csv'))).rejects.toThrow('not a CSV file')
  })

  it('turns down a very large file without reading it', async () => {
    const file = new File(['Title\nDune'], 'a.csv')
    Object.defineProperty(file, 'size', { value: MAX_FILE_BYTES + 1 })
    await expect(readGoodreadsFile(file)).rejects.toThrow('larger than 10 MB')
  })
})
