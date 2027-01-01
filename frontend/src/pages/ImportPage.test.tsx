import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import { aBook, aUser, deferred, fakeApi, json, page, signIn, token, tokens, type Call } from '../test/fakeApi'
import { goodreadsCsv } from '../test/goodreadsCsv'
import type { BookImportItem, BookResponse } from '../api/types'

beforeEach(() => {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false, media: query, addEventListener() {}, removeEventListener() {},
  }))
  window.scrollTo = () => {}
  Element.prototype.scrollIntoView = () => {}
})

const IMPORT = '/api/books/import'

/** Saves imported books like the real one: same title means duplicate, and "Bad" is invalid. */
function backend(
  saved: BookResponse[] = [],
  override: (call: Call) => Response | Promise<Response> | undefined = () => undefined,
) {
  const add = (items: BookImportItem[]) => ({
    results: items.map((item, index) => {
      if (item.title === 'Bad') return { index, status: 'INVALID', message: 'Invalid isbn format.', book: null }
      if (saved.some((b) => b.title === item.title)) return { index, status: 'DUPLICATE', message: null, book: null }
      const { title, shelf } = item
      const book = aBook({ id: `i-${title}`, title, shelf, pageCount: null, createdAt: `${item.addedAt ?? '2027-01-01'}T00:00:00Z` })
      saved.push(book)
      return { index, status: 'CREATED', message: null, book }
    }),
  })
  const api = fakeApi((call) => {
    const special = override(call)
    if (special) return special
    const userId = call.token === token('u2') ? 'u2' : 'u1'
    if (call.path === '/api/users/me') return json(aUser({ id: userId }))
    if (call.path === '/api/shelves') return json(page(userId === 'u1' ? saved : []))
    if (call.path === '/api/reading-tests') return json(page([]))
    if (call.path === '/api/auth/login') return json(tokens('u2'))
    if (call.path === '/api/auth/logout') return json(null, 204)
    if (call.path === IMPORT) return json(add(call.body.books))
    throw new Error(`unexpected ${call.method} ${call.path}`)
  })
  const batches = () => api.calls.filter((c) => c.path === IMPORT)
  return { ...api, add, batches }
}

function open(url = '/import') {
  signIn('u1')
  const router = createMemoryRouter([{ path: '*', element: <App /> }], { initialEntries: [url] })
  render(<RouterProvider router={router} />)
  return { user: userEvent.setup({ applyAccept: false }), router }
}

const csvFile = (books: Array<Record<string, string>>) => new File([goodreadsCsv(books)], 'goodreads_library_export.csv')
const manyBooks = (count: number) =>
  Array.from({ length: count }, (_, i) => ({ Title: `Book ${i + 1}`, 'Exclusive Shelf': 'to-read' }))
const input = () => screen.findByLabelText('Goodreads export (CSV file)')

/** The figures in the preview or the summary. */
function counts() {
  const list = document.querySelector('.import-counts')!
  return Object.fromEntries([...list.children].map((c) => [c.querySelector('dt')!.textContent, c.querySelector('dd')!.textContent]))
}

/** Answers a held request and lets everything that follows from it settle. */
const settle = (held: ReturnType<typeof deferred<Response>>, response: Response) =>
  act(async () => {
    held.resolve(response)
    await new Promise((resolve) => setTimeout(resolve, 0))
  })

describe('choosing a file', () => {
  it.each(['/shelves', '/profile', '/search'])('is linked from %s', async (url) => {
    backend()
    const { user, router } = open(url)
    await user.click(await screen.findByRole('link', { name: /^Import/ }))
    expect(router.state.location.pathname).toBe('/import')
    expect(await input()).toBeInTheDocument()
  })

  it.each([
    ['PK\u0000', 'not a CSV file'],
    ['Name\nDune', 'no Title column'],
    ['', 'empty'],
  ])('explains what is wrong with a file of %j, and takes another', async (content, message) => {
    backend()
    const { user } = open()
    await user.upload(await input(), new File([content], 'wrong.csv'))
    expect(await screen.findByRole('alert')).toHaveTextContent(message)
    expect(screen.getByRole('alert')).toHaveTextContent('wrong.csv')
    expect(await input()).toHaveAccessibleDescription(expect.stringContaining(message))
    await user.upload(await input(), csvFile(manyBooks(1)))
    expect(await screen.findByRole('heading', { name: '1 book found' })).toHaveFocus()
  })

  it('takes a dropped file, wherever on the page, but only one', async () => {
    backend()
    open()
    await input()
    const drop = (files: File[]) => fireEvent.drop(document.body, { dataTransfer: { files, types: ['Files'] } })
    expect(drop([csvFile([]), csvFile([])])).toBe(false) // the browser must not open it
    expect(await screen.findByRole('alert')).toHaveTextContent('one file at a time')
    drop([csvFile(manyBooks(2))])
    expect(await screen.findByRole('heading', { name: '2 books found' })).toBeInTheDocument()
  })
})

describe('the preview', () => {
  const library: Array<Record<string, string>> = [
    { Title: 'Reading', 'Exclusive Shelf': 'currently-reading' },
    { Title: 'Read', 'Exclusive Shelf': 'read', 'Date Read': '2024/02/31' },
    { Title: 'Wanted', 'Exclusive Shelf': 'to-read', 'My Review': 'n'.repeat(5001) },
    { Title: 'Quit 1', 'Exclusive Shelf': 'did-not-finish', 'Date Read': '2024/03/22' },
    { Title: 'Quit 2', 'Exclusive Shelf': 'did-not-finish' },
    { Title: 'Odd', 'Exclusive Shelf': 'reference' },
    { Author: 'Nobody', 'Exclusive Shelf': 'read' },
  ]

  it('shows what will happen, and asks about custom shelves before it sends anything', async () => {
    const api = backend()
    const { user } = open()
    await user.upload(await input(), csvFile(library))
    expect(await screen.findByRole('heading', { name: '6 books found' })).toHaveFocus()
    expect(counts()).toEqual({ Reading: '1', 'Want to read': '1', Finished: '1' })
    expect(screen.getByText('Row 8')).toBeInTheDocument()
    expect(screen.getByText('It has no title.')).toBeInTheDocument()
    expect(screen.getByText(/“2024\/02\/31” is not a possible date/)).toBeInTheDocument()
    expect(screen.getByText(/shortened to 5,000 characters/)).toBeInTheDocument()

    const quit = screen.getByLabelText('did-not-finish (2 books)')
    const odd = screen.getByLabelText('reference (1 book)')
    await user.click(screen.getByRole('button', { name: 'Import books' }))
    expect(quit).toHaveFocus()
    expect(quit).toHaveAccessibleDescription('Choose a shelf, or leave these books out.')
    expect(api.batches()).toHaveLength(0)

    await user.selectOptions(quit, 'Finished')
    await user.selectOptions(odd, 'Don’t import these')
    expect(counts()).toEqual({ Reading: '1', 'Want to read': '1', Finished: '3' })
    await user.click(screen.getByRole('button', { name: 'Import 5 books' }))
    expect(await screen.findByRole('heading', { name: 'Import finished' })).toHaveFocus()
    const sent = api.batches()[0].body.books
    expect(sent.map((b: BookImportItem) => [b.title, b.shelf, b.finishedAt])).toEqual([
      ['Reading', 'reading', undefined], ['Read', 'finished', undefined], ['Wanted', 'want-to-read', undefined],
      ['Quit 1', 'finished', '2024-03-22'], ['Quit 2', 'finished', undefined],
    ])
    expect(counts()).toEqual({ Added: '5', Duplicates: '0', 'Not imported': '2' })
    expect(screen.getByText('You left out the shelf “reference”.')).toBeInTheDocument()
  })

  it('says what is never imported, only when the file has it', async () => {
    backend()
    const { user } = open()
    const tagged = { 'Exclusive Shelf': 'read', Bookshelves: 'favorites, read', 'Read Count': '2' }
    await user.upload(await input(), csvFile([{ Title: 'A', ...tagged }, { Title: 'B', 'Exclusive Shelf': 'read', 'Read Count': '1' }]))
    const section = (await screen.findByRole('heading', { name: 'What won’t be imported' })).closest('section')!
    expect(section).toHaveTextContent('In this file: “favorites”.')
    expect(section).toHaveTextContent('1 book was read more than once')
    expect(screen.queryByRole('heading', { name: 'Books on other main shelves' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Choose another file' }))
    await user.upload(await input(), csvFile([{ Title: 'B', 'Exclusive Shelf': 'read', Bookshelves: 'read', 'Read Count': '1' }]))
    await screen.findByRole('heading', { name: '1 book found' })
    expect(screen.queryByText(/won’t be imported/)).not.toBeInTheDocument()
  })

  it('lists the books that lose their read date, as soon as their shelf is known', async () => {
    backend()
    const { user } = open()
    const read = { 'Date Read': '2024/03/22' }
    await user.upload(await input(), csvFile([
      { Title: 'Again', 'Exclusive Shelf': 'to-read', ...read },
      { Title: 'Done', 'Exclusive Shelf': 'read', ...read },
      { Title: 'Quit', 'Exclusive Shelf': 'did-not-finish', ...read },
    ]))
    const list = () => screen.getByText(/^Imported without the date/).closest('details')!
    await screen.findByText('Imported without the date you read it (1)')
    expect(list()).toHaveTextContent('You read it on 22 March 2024, but it goes to Want to read.')
    await user.selectOptions(screen.getByLabelText('did-not-finish (1 book)'), 'Reading')
    expect(within(list()).getByText('Quit')).toBeInTheDocument()
    await user.selectOptions(screen.getByLabelText('did-not-finish (1 book)'), 'Finished')
    expect(within(list()).queryByText('Quit')).not.toBeInTheDocument()
    expect(within(list()).queryByText('Done')).not.toBeInTheDocument()
  })

  it('can go back to choose another file', async () => {
    backend()
    const { user } = open()
    await user.upload(await input(), csvFile(library))
    await user.click(await screen.findByRole('button', { name: 'Choose another file' }))
    expect(screen.getByRole('heading', { name: 'Get your file from Goodreads' })).toHaveFocus()
  })
})

describe('importing', () => {
  async function start(books: Array<Record<string, string>>) {
    const view = open()
    await view.user.upload(await input(), csvFile(books))
    await view.user.click(await screen.findByRole('button', { name: /^Import \d/ }))
    return view
  }

  it('sends batches of 200 one after another, and adds the books to the library', async () => {
    const first = deferred()
    const second = deferred()
    const api = backend([aBook({ title: 'Book 2' })], (c) =>
      c.path === IMPORT ? [first, second][api.batches().length - 1]?.promise : undefined,
    )
    const { user } = await start([{ Title: 'Bad', 'Exclusive Shelf': 'read' }, ...manyBooks(449)])
    const progress = await screen.findByRole('progressbar')
    expect(screen.getByRole('heading', { name: 'Importing your books' })).toHaveFocus()
    expect(api.batches()).toHaveLength(1)
    await settle(first, json(api.add(api.batches()[0].body.books)))
    expect(progress).toHaveAttribute('aria-valuetext', '200 of 450 books done')
    expect(screen.getByText(/^200 of 450 books done/)).toHaveRole('status')
    expect(api.batches()).toHaveLength(2)
    await settle(second, json(api.add(api.batches()[1].body.books)))

    expect(await screen.findByRole('heading', { name: 'Import finished' })).toHaveFocus()
    expect(api.batches().map((c) => c.body.books.length)).toEqual([200, 200, 50])
    expect(api.batches()[2].body.books[49].title).toBe('Book 449')
    expect(counts()).toEqual({ Added: '448', Duplicates: '1', 'Not imported': '1' })
    expect(screen.getByText('Invalid isbn format.')).toBeInTheDocument()
    const duplicates = screen.getByText('Already in your library, or twice in the file (1)').closest('details')!
    expect(within(duplicates).getByText('Book 2')).toBeInTheDocument()

    await user.click(screen.getByRole('link', { name: 'Go to your library' }))
    expect(await screen.findByRole('button', { name: 'Book 449' })).toBeInTheDocument()
    expect(api.count('GET', '/api/shelves')).toBe(1)
  })

  it('keeps what was done when a batch fails, and continues from there', async () => {
    // The second request saves its books, but its answer gets lost.
    const api = backend([], (c) => {
      if (c.path !== IMPORT || api.batches().length !== 2) return undefined
      api.add(c.body.books.slice(0, 30))
      throw new TypeError('Failed to fetch')
    })
    const { user } = await start(manyBooks(250))
    expect(await screen.findByRole('alert')).toHaveTextContent('could not reach ShelfLife')
    expect(screen.getByRole('heading', { name: 'The import stopped partway' })).toHaveFocus()
    expect(screen.getByText('200 of 250 books done.')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Continue' }))
    expect(await screen.findByRole('heading', { name: 'Import finished' })).toHaveFocus()
    expect(api.batches().map((c) => c.body.books[0].title)).toEqual(['Book 1', 'Book 201', 'Book 201'])
    expect(counts()).toEqual({ Added: '220', Duplicates: '30', 'Not imported': '0' })
    expect(screen.getByText(/may have been added by this import/)).toBeInTheDocument()
    // The books from the lost answer are there too.
    await user.click(screen.getByRole('link', { name: 'Go to your library' }))
    expect(await screen.findByRole('button', { name: 'Book 201' })).toBeInTheDocument()
  })

  it('can stop after a failure, and lists the books that are left', async () => {
    const api = backend([], (c) =>
      c.path === IMPORT && api.batches().length === 2 ? json({ code: 'X', message: 'Too busy.' }, 503) : undefined,
    )
    const { user } = await start(manyBooks(203))
    expect(await screen.findByRole('alert')).toHaveTextContent('Too busy.')
    await user.click(screen.getByRole('button', { name: 'Stop here' }))
    expect(screen.getByRole('heading', { name: 'Import stopped' })).toHaveFocus()
    expect(counts()).toEqual({ Added: '200', Duplicates: '0', 'Not imported': '3' })
    expect(screen.getByText('Book 203')).toBeInTheDocument()
  })

  /** Saves the nth batch, and then loses the answer. */
  function losing(batch: number) {
    const api = backend([], (c) => {
      if (c.path !== IMPORT || api.batches().length !== batch) return undefined
      api.add(c.body.books)
      throw new TypeError('Failed to fetch')
    })
    return api
  }
  const listed = (title: RegExp) => [...screen.getByText(title).closest('details')!.querySelectorAll('strong')].map((b) => b.textContent)

  it('sets a batch without an answer apart when the user stops there', async () => {
    losing(2)
    const { user } = await start(manyBooks(405))
    await user.click(await screen.findByRole('button', { name: 'Stop here' }))
    expect(screen.getByRole('heading', { name: 'Import stopped' })).toHaveFocus()
    expect(counts()).toEqual({ Added: '200', Duplicates: '0', 'Not confirmed': '200', 'Not imported': '5' })
    const lost = listed(/^Not confirmed, may have been added/)
    expect([lost[0], lost.at(-1)]).toEqual(['Book 201', 'Book 400'])
    expect(listed(/^Not imported \(/)).toEqual(['Book 401', 'Book 402', 'Book 403', 'Book 404', 'Book 405'])
    await user.click(screen.getByRole('link', { name: 'Go to your library' }))
    expect(await screen.findByRole('button', { name: 'Book 400' })).toBeInTheDocument()
  })

  it.each([
    [429, 'RATE_LIMITED', 'imported a lot of books'],
    [409, 'IMPORT_IN_PROGRESS', 'Another import to your library is still running'],
  ])('asks to wait after a %i, and continues from there', async (status, code, message) => {
    let refused = 0
    const api = backend([], (c) => {
      if (c.path !== IMPORT || api.batches().length < 2 || refused === 2) return undefined
      refused += 1
      return json({ code, message: 'Conflict' }, status)
    })
    const { user } = await start(manyBooks(203))
    for (let i = 0; i < 2; i += 1) {
      expect(await screen.findByRole('alert')).toHaveTextContent(message)
      expect(screen.getByRole('alert')).toHaveTextContent('Wait a moment, then continue.')
      expect(screen.getByText('200 of 203 books done.')).toBeInTheDocument()
      await user.click(screen.getByRole('button', { name: 'Continue' }))
    }
    expect(await screen.findByRole('heading', { name: 'Import finished' })).toHaveFocus()
    expect(counts()).toEqual({ Added: '203', Duplicates: '0', 'Not imported': '0' })
  })

  it('remembers that a batch may have been added when the next attempt is refused', async () => {
    const api = backend([], (c) => {
      if (c.path !== IMPORT) return undefined
      if (api.batches().length === 1) {
        api.add(c.body.books)
        throw new TypeError('Failed to fetch')
      }
      return json({ code: 'IMPORT_IN_PROGRESS', message: 'Busy' }, 409)
    })
    const { user } = await start(manyBooks(3))
    await user.click(await screen.findByRole('button', { name: 'Continue' }))
    await screen.findByText(/Another import to your library/)
    await user.click(screen.getByRole('button', { name: 'Stop here' }))
    expect(counts()).toEqual({ Added: '0', Duplicates: '0', 'Not confirmed': '3', 'Not imported': '0' })
  })

  it('keeps each request under 900 KB, and counts every book', async () => {
    const api = backend()
    // Three bytes a character, so 200 of these are about 3 MB.
    const books = manyBooks(130).map((book) => ({ ...book, 'My Review': '読'.repeat(5000) }))
    await start([...books, ...manyBooks(330).slice(130)])
    expect(await screen.findByRole('heading', { name: 'Import finished' })).toBeInTheDocument()
    expect(counts()).toEqual({ Added: '330', Duplicates: '0', 'Not imported': '0' })
    const sizes = api.batches().map((c) => new TextEncoder().encode(JSON.stringify(c.body)).length)
    expect(Math.max(...sizes)).toBeLessThanOrEqual(900_000)
    expect(sizes[0]).toBeGreaterThan(880_000)
    expect(api.batches().every((c) => c.body.books.length <= 200)).toBe(true)
    expect(api.batches().flatMap((c) => c.body.books.map((b: BookImportItem) => b.title))).toEqual(
      manyBooks(330).map((b) => b.Title),
    )
  })

  /** Leaves for the calendar during the first batch, which is saved before its answer is lost. */
  async function leaveDuringLostBatch() {
    const first = deferred<void>()
    const api = backend([], (c) => {
      if (c.path !== IMPORT) return undefined
      api.add(c.body.books)
      return first.promise.then(() => Promise.reject(new TypeError('Failed to fetch')))
    })
    vi.stubGlobal('confirm', () => true)
    const { user } = await start(manyBooks(250))
    await user.click(screen.getByRole('link', { name: 'Calendar' }))
    await screen.findByRole('heading', { name: 'Reading calendar' })
    const lose = () =>
      act(async () => {
        first.resolve()
        await new Promise((resolve) => setTimeout(resolve, 0))
      })
    return { api, user, lose }
  }

  it('still gets the saved books when the user has left before the answer was lost', async () => {
    const { user, lose } = await leaveDuringLostBatch()
    await lose()
    await user.click(screen.getByRole('link', { name: 'Library' }))
    expect(await screen.findByRole('button', { name: 'Book 200' })).toBeInTheDocument()
  })

  it.each([
    ['nobody is signed in', () => localStorage.clear()],
    ['someone else is signed in', () => signIn('u2')],
  ])('does not load the library again after that when %s', async (_, change) => {
    const { api, lose } = await leaveDuringLostBatch()
    change()
    await lose()
    expect(api.count('GET', '/api/shelves')).toBe(1)
  })

  it('warns before leaving while it runs, and stops once the user has left', async () => {
    const first = deferred()
    const api = backend([], (c) => (c.path === IMPORT ? first.promise : undefined))
    const confirm = vi.fn(() => false)
    vi.stubGlobal('confirm', confirm)
    const { user, router } = await start(manyBooks(250))
    const unload = () => fireEvent(window, new Event('beforeunload', { cancelable: true }))
    expect(unload()).toBe(false)
    await user.click(screen.getByRole('link', { name: 'Calendar' }))
    expect(confirm).toHaveBeenCalledTimes(1)
    expect(router.state.location.pathname).toBe('/import')

    confirm.mockReturnValue(true)
    await user.click(screen.getByRole('link', { name: 'Calendar' }))
    expect(await screen.findByRole('heading', { name: 'Reading calendar' })).toBeInTheDocument()
    expect(unload()).toBe(true)
    await settle(first, json(api.add(api.batches()[0].body.books)))
    expect(api.batches()).toHaveLength(1)
    // What was on its way is still added.
    await user.click(screen.getByRole('link', { name: 'Library' }))
    expect(await screen.findByRole('button', { name: 'Book 200' })).toBeInTheDocument()
  })

  it('does not warn when nothing is running', async () => {
    backend()
    const confirm = vi.fn(() => false)
    vi.stubGlobal('confirm', confirm)
    const { user } = await start(manyBooks(1))
    await screen.findByRole('heading', { name: 'Import finished' })
    await user.click(screen.getByRole('link', { name: 'Calendar' }))
    expect(await screen.findByRole('heading', { name: 'Reading calendar' })).toBeInTheDocument()
    expect(confirm).not.toHaveBeenCalled()
  })

  it('stops when the user logs out and another logs in, and sends nothing as them', async () => {
    const first = deferred()
    const api = backend([], (c) => (c.path === IMPORT ? first.promise : undefined))
    const confirm = vi.fn(() => false)
    vi.stubGlobal('confirm', confirm)
    const { user, router } = await start(manyBooks(250))
    await user.click(screen.getByRole('button', { name: 'Account' }))
    await user.click(screen.getByRole('button', { name: 'Log out' }))
    expect(confirm).not.toHaveBeenCalled()
    await user.type(await screen.findByLabelText('Email'), 'u2@example.test')
    await user.type(screen.getByLabelText('Password'), 'secret-password')
    await user.click(screen.getByRole('button', { name: 'Log in' }))
    await screen.findByRole('button', { name: 'Account' })
    await settle(first, json(api.add(api.batches()[0].body.books)))
    expect(api.batches().map((c) => c.token)).toEqual([token('u1')])

    await act(() => router.navigate('/shelves'))
    await screen.findByText('Your bookcase is ready for its first book')
    await act(() => router.navigate('/import'))
    expect(await input()).toBeInTheDocument()
    expect(api.batches()).toHaveLength(1)
  })

  it('stops when another tab logs in as someone else, and can’t be continued', async () => {
    const first = deferred()
    const api = backend([], (c) => (c.path === IMPORT ? first.promise : undefined))
    await start(manyBooks(250))
    await screen.findByRole('progressbar')
    signIn('u2')
    await settle(first, json(api.add(api.batches()[0].body.books)))
    expect(await screen.findByRole('alert')).toHaveTextContent('Someone else has logged in')
    const step = within(screen.getByRole('heading', { name: 'The import stopped partway' }).closest('section')!)
    expect(step.queryByRole('button', { name: 'Continue' })).not.toBeInTheDocument()
    expect(step.getByText('200 of 250 books done.')).toBeInTheDocument()
    await waitFor(() => expect(api.batches()).toHaveLength(1))
    // Theirs are never loaded into this user's library.
    expect(api.calls.filter((c) => c.path === '/api/shelves').every((c) => c.token === token('u1'))).toBe(true)
  })
})
