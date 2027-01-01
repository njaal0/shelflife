import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import { AuthProvider, useAuth } from '../auth/AuthContext'
import { BooksProvider, useBooks } from '../books/BooksContext'
import { BookPanel } from '../components/BookPanel'
import { DailyMinutesForm } from '../components/ReadingSpeedCard'
import { ReadingTestProvider } from '../reading/ReadingTestContext'
import { aBook, aTest, aUser, deferred, fakeApi, json, page, signIn, token, tokens, type Call } from '../test/fakeApi'
import type { BookResponse, UserResponse } from '../api/types'

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2027, 0, 1, 12))
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false, media: query, addEventListener() {}, removeEventListener() {},
  }))
  window.scrollTo = () => {}
  Element.prototype.scrollIntoView = () => {}
})

/** A small stateful backend behind the whole app. */
function backend(
  books: BookResponse[],
  user: Partial<UserResponse> = {},
  override: (call: Call) => Response | Promise<Response> | undefined = () => undefined,
) {
  let me = aUser(user)
  return fakeApi((call) => {
    const special = override(call)
    if (special) return special
    const { method, path, body } = call
    if (path === '/api/users/me') {
      if (method === 'PUT') me = { ...me, ...body }
      return json(me)
    }
    if (path === '/api/shelves') return json(page(books))
    if (path === '/api/reading-tests') return json(page([]))
    if (path.endsWith('/ratings')) return json({ averageRating: null, ratingCount: 0, distribution: {} })
    const id = path.split('/')[3]
    const index = books.findIndex((b) => b.id === id)
    if (method === 'PUT') return json((books[index] = { ...books[index], ...body }))
    if (method === 'DELETE' && path.endsWith('/schedule')) {
      return json((books[index] = { ...books[index], plannedStart: null, plannedFinish: null }))
    }
    if (method === 'DELETE' && path.endsWith('/rating')) return json((books[index] = { ...books[index], rating: null }))
    throw new Error(`unexpected ${method} ${path}`)
  })
}

function open(url: string) {
  signIn('u1')
  render(
    <MemoryRouter initialEntries={[url]}>
      <App />
    </MemoryRouter>,
  )
  return userEvent.setup()
}

const puts = (api: ReturnType<typeof fakeApi>) => api.calls.filter((c) => c.method === 'PUT').map((c) => c.body)
const setDate = (input: HTMLElement, value: string) => fireEvent.change(input, { target: { value } })
/** Answers a held request and lets everything that follows from it settle. */
const settle = (held: ReturnType<typeof deferred<Response>>, response: Response) =>
  act(async () => {
    held.resolve(response)
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
const failure = () => json({ code: 'X', message: 'boom' }, 500)

describe('calendar schedule form', () => {
  const form = async (action = 'Add to calendar') => {
    const button = await screen.findByRole('button', { name: action })
    const scope = within(button.closest('form')!)
    return {
      button,
      book: scope.getByLabelText('Book'),
      start: scope.getByLabelText('Start date'),
      finish: scope.getByLabelText('Finish date') as HTMLInputElement,
    }
  }

  it('prefills a 10-hour book at 30 min a day as 20 days and saves those dates', async () => {
    const api = backend([aBook()])
    const user = open('/calendar')
    const { button, start, finish } = await form()
    expect(screen.getByText(/Takes you about 20 days at 30 min a day/)).toBeInTheDocument()
    expect(start).toHaveValue('2027-01-01')
    expect(finish).toHaveValue('2027-01-20')
    setDate(start, '2027-02-20')
    expect(finish).toHaveValue('2027-03-11')
    await user.click(button)
    await waitFor(() => expect(puts(api)).toEqual([{ plannedStart: '2027-02-20', plannedFinish: '2027-03-11' }]))
    expect(await screen.findByText('Planned 20 Feb to 11 Mar')).toBeInTheDocument()
  })

  it('keeps a finish date chosen by hand, and goes back to the estimate for another book', async () => {
    const api = backend([aBook(), aBook({ id: 'b2', title: 'Second', pageCount: 30 })])
    const user = open('/calendar')
    const { button, book, start, finish } = await form()
    setDate(finish, '2027-01-05')
    setDate(start, '2027-01-02')
    expect(finish).toHaveValue('2027-01-05')
    expect(screen.getByText(/so until 21 Jan/)).toBeInTheDocument()
    await user.selectOptions(book, 'b2')
    expect(finish).toHaveValue('2027-01-02')
    await user.selectOptions(book, 'b1')
    setDate(finish, '2027-01-05')
    await user.click(button)
    await waitFor(() => expect(puts(api)).toEqual([{ plannedStart: '2027-01-02', plannedFinish: '2027-01-05' }]))
  })

  it('rejects a finish before the start, and allows the same day', async () => {
    const api = backend([aBook()])
    const user = open('/calendar')
    const { button, finish } = await form()
    setDate(finish, '2026-12-31')
    await user.click(button)
    expect(screen.getByRole('alert')).toHaveTextContent('can’t be before the start date')
    expect(puts(api)).toEqual([])
    setDate(finish, '2027-01-01')
    await user.click(button)
    await waitFor(() => expect(puts(api)).toHaveLength(1))
  })

  it('can schedule a book with nothing to estimate from, once a finish date is chosen', async () => {
    const api = backend([aBook({ pageCount: null })], { wordsPerMinute: null, dailyReadingMinutes: null })
    const user = open('/calendar')
    const { button, finish } = await form()
    expect(finish).toHaveValue('')
    await user.click(button)
    expect(screen.getByRole('alert')).toHaveTextContent('Choose a start date and a finish date')
    setDate(finish, '2027-01-09')
    await user.click(button)
    await waitFor(() => expect(puts(api)).toEqual([{ plannedStart: '2027-01-01', plannedFinish: '2027-01-09' }]))
  })

  const scheduled = { plannedStart: '2026-12-10', plannedFinish: '2027-01-15' }

  it('shows the dates a book already has, and keeps them when nothing is edited', async () => {
    const api = backend([aBook(scheduled)])
    const user = open('/calendar')
    const { button, start, finish } = await form('Change plan')
    expect(start).toHaveValue('2026-12-10')
    expect(finish).toHaveValue('2027-01-15')
    expect(screen.getByText('Already planned for 10 Dec 2026 to 15 Jan.')).toBeInTheDocument()
    await user.click(button)
    await waitFor(() => expect(puts(api)).toEqual([scheduled]))
  })

  it('keeps the real start date of a book without a finish date', async () => {
    const api = backend([aBook({ plannedStart: '2026-12-30' })])
    const user = open('/calendar')
    const { button, start, finish } = await form('Change plan')
    expect(screen.getByText('Already planned from 30 Dec 2026, with no finish date.')).toBeInTheDocument()
    expect(start).toHaveValue('2026-12-30')
    expect(finish).toHaveValue('2027-01-18')
    await user.click(button)
    await waitFor(() => expect(puts(api)).toEqual([{ plannedStart: '2026-12-30', plannedFinish: '2027-01-18' }]))
  })

  it('does not make up a start date for a book that only has a finish date', async () => {
    const api = backend([aBook({ plannedFinish: '2026-12-15' })])
    const user = open('/calendar')
    const { button, start, finish } = await form('Change plan')
    expect(start).toHaveValue('')
    expect(finish).toHaveValue('2026-12-15')
    await user.click(button)
    expect(screen.getByRole('alert')).toHaveTextContent('Choose a start date and a finish date')
    expect(puts(api)).toEqual([])
  })

  it('points out a saved finish date when the start moves, and then shows what was saved', async () => {
    const api = backend([aBook(scheduled)])
    const user = open('/calendar')
    const { button, start, finish } = await form('Change plan')
    expect(screen.queryByText(/saved/)).not.toBeInTheDocument()
    setDate(start, '2026-12-20')
    expect(finish).toHaveValue('2027-01-15')
    expect(screen.getByText(/still the saved one, 15 Jan/)).toBeInTheDocument()
    setDate(start, '2027-02-01')
    expect(finish).toHaveValue('2027-01-15')
    expect(screen.getByText(/15 Jan, is now before the start date/)).toBeInTheDocument()
    await user.click(button)
    expect(screen.getByRole('alert')).toHaveTextContent('can’t be before the start date')
    expect(puts(api)).toEqual([])
    setDate(finish, '2027-02-10')
    expect(screen.queryByText(/saved/)).not.toBeInTheDocument()
    await user.click(button)
    expect(await screen.findByText('Already planned for 1 Feb to 10 Feb.')).toBeInTheDocument()
    expect(puts(api)).toEqual([{ plannedStart: '2027-02-01', plannedFinish: '2027-02-10' }])
    expect(start).toHaveValue('2027-02-01')
    expect(finish).toHaveValue('2027-02-10')
    // The drafts are gone, so the next edit is measured against the new dates.
    setDate(start, '2027-02-02')
    expect(screen.getByText(/still the saved one, 10 Feb/)).toBeInTheDocument()
  })

  it('shows each book its own dates, and today for one without any', async () => {
    backend([aBook(scheduled), aBook({ id: 'b2', title: 'Second', pageCount: 30 })])
    const user = open('/calendar')
    const { button, book, start, finish } = await form('Change plan')
    setDate(start, '2026-12-20')
    await user.selectOptions(book, 'b2')
    expect(button).toHaveTextContent('Add to calendar')
    expect(start).toHaveValue('2027-01-01')
    expect(finish).toHaveValue('2027-01-01')
    await user.click(button)
    expect(await screen.findByText('Already planned for 1 Jan.')).toBeInTheDocument()
    expect(button).toHaveTextContent('Change plan')
  })

  it('keeps a date typed while a save is running', async () => {
    const slow = deferred()
    backend([aBook()], {}, (c) => (c.method === 'PUT' ? slow.promise : undefined))
    const user = open('/calendar')
    const { button, start, finish } = await form()
    await user.click(button)
    setDate(start, '2027-01-03')
    await settle(slow, json(aBook({ plannedStart: '2027-01-01', plannedFinish: '2027-01-20' })))
    expect(start).toHaveValue('2027-01-03')
    expect(finish).toHaveValue('2027-01-20')
  })
})

describe('library', () => {
  it('opens the book a link points to', async () => {
    backend([aBook(), aBook({ id: 'b2', title: 'Second', shelf: 'want-to-read' })])
    open('/shelves?book=b2')
    expect(await screen.findByRole('heading', { name: 'Second' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'First' })).not.toBeInTheDocument()
  })

  it('moves the focus to the reading speed card once the minutes are saved', async () => {
    backend([], { dailyReadingMinutes: null })
    const user = open('/shelves')
    await user.type(await screen.findByLabelText('Minutes you read a day'), '45{Enter}')
    expect(await screen.findByRole('link', { name: '45 min a day' })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Reading speed' })).toHaveFocus()
  })

  it('leaves the focus alone when it is elsewhere as the minutes are saved', async () => {
    const slow = deferred()
    backend([], { dailyReadingMinutes: null }, (c) => (c.method === 'PUT' ? slow.promise : undefined))
    const user = open('/shelves')
    await user.type(await screen.findByLabelText('Minutes you read a day'), '45{Enter}')
    const outside = screen.getAllByRole('link').find((link) => !link.closest('.speed-card'))!
    act(() => outside.focus())
    await settle(slow, json(aUser({ dailyReadingMinutes: 45 })))
    expect(screen.getByRole('link', { name: '45 min a day' })).toBeInTheDocument()
    expect(outside).toHaveFocus()
  })
})

describe('book panel', () => {
  it('validates, saves and edits the page count and updates the estimate', async () => {
    const api = backend([aBook({ pageCount: null })])
    const user = open('/shelves?book=b1')
    const input = await screen.findByLabelText('Page count')
    await user.type(input, '50001')
    await user.click(screen.getByRole('button', { name: 'Save pages' }))
    expect(screen.getByRole('alert')).toHaveTextContent('from 1 to 50000')
    expect(puts(api)).toEqual([])
    await user.clear(input)
    await user.type(input, '600')
    await user.click(screen.getByRole('button', { name: 'Save pages' }))
    expect(await screen.findByText(/Takes you about 10 hours, or 20 days at 30 min a day/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Edit page count' }))
    await user.clear(screen.getByLabelText('Page count'))
    await user.type(screen.getByLabelText('Page count'), '30')
    await user.click(screen.getByRole('button', { name: 'Save pages' }))
    expect(await screen.findByText(/less than|about 1 hour, or 1 day at/)).toBeInTheDocument()
    expect(puts(api)).toEqual([{ pageCount: 600 }, { pageCount: 30 }])
    expect(api.count('GET', '/api/shelves')).toBe(1)
  })

  it('fills the finish date from the estimate and rejects one before the start', async () => {
    const api = backend([aBook()])
    const user = open('/shelves?book=b1')
    const start = await screen.findByLabelText('Planned start')
    const finish = screen.getByLabelText('Planned finish')
    setDate(start, '2027-01-01')
    expect(finish).toHaveValue('2027-01-20')
    setDate(finish, '2026-12-01')
    await user.click(screen.getByRole('button', { name: 'Save plan' }))
    expect(screen.getByRole('alert')).toHaveTextContent('can’t be before')
    expect(puts(api)).toEqual([])
  })
})

describe('page count lookup', () => {
  const lookup = '/api/books/b1/page-count/lookup'

  it('fills in the page count that was found', async () => {
    const book = aBook({ googleBookId: 'g1', pageCount: null })
    const api = backend([book], {}, (c) => (c.path === lookup ? json({ ...book, pageCount: 600 }) : undefined))
    const user = open('/shelves?book=b1')
    await user.click(await screen.findByRole('button', { name: 'Look it up' }))
    expect(await screen.findByText(/^600 pages/)).toBeInTheDocument()
    expect(screen.getByText(/Takes you about 10 hours/)).toBeInTheDocument()
    expect(api.count('POST', lookup)).toBe(1)
  })

  it('says so when none was found, and still takes one by hand', async () => {
    const book = aBook({ googleBookId: 'g1', pageCount: null })
    const api = backend([book], {}, (c) => (c.path === lookup ? json(book) : undefined))
    const user = open('/shelves?book=b1')
    await user.click(await screen.findByRole('button', { name: 'Look it up' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Google Books has no page count for this book')
    expect(screen.getByLabelText('Page count')).toBeInTheDocument()
    expect(api.count('POST', lookup)).toBe(1)
  })
})

describe('book panel finish date', () => {
  const dates = async () => ({
    start: await screen.findByLabelText('Planned start'),
    finish: screen.getByLabelText('Planned finish'),
  })
  async function savePages(user: ReturnType<typeof userEvent.setup>, pages: string) {
    await user.click(screen.getByRole('button', { name: 'Edit page count' }))
    await user.clear(screen.getByLabelText('Page count'))
    await user.type(screen.getByLabelText('Page count'), pages)
    await user.click(screen.getByRole('button', { name: 'Save pages' }))
    await screen.findByText(new RegExp(`^${pages} pages`))
  }

  it('follows a new page count until it is saved, and then stays', async () => {
    const api = backend([aBook()])
    const user = open('/shelves?book=b1')
    const { start, finish } = await dates()
    setDate(start, '2027-01-01')
    expect(finish).toHaveValue('2027-01-20')
    await savePages(user, '300')
    expect(finish).toHaveValue('2027-01-10')
    await user.click(screen.getByRole('button', { name: 'Save plan' }))
    await waitFor(() => expect(puts(api)).toContainEqual({ plannedStart: '2027-01-01', plannedFinish: '2027-01-10' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save plan' })).toBeDisabled())
    await savePages(user, '900')
    expect(finish).toHaveValue('2027-01-10')
  })

  /** The form for changing the minutes is on another page, so this saves them from next to the panel. */
  function openPanel() {
    signIn('u1')
    function Panel() {
      const { updateProfile } = useAuth()
      const { books } = useBooks()
      return (
        <>
          <button onClick={() => void updateProfile({ dailyReadingMinutes: 60 })}>An hour a day</button>
          {books[0] && <BookPanel book={books[0]} onRemoved={() => {}} />}
        </>
      )
    }
    render(
      <MemoryRouter>
        <AuthProvider>
          <BooksProvider>
            <ReadingTestProvider>
              <Panel />
            </ReadingTestProvider>
          </BooksProvider>
        </AuthProvider>
      </MemoryRouter>,
    )
  }

  it('follows new daily minutes', async () => {
    const api = backend([aBook()])
    openPanel()
    const { start, finish } = await dates()
    setDate(start, '2027-01-01')
    expect(finish).toHaveValue('2027-01-20')
    await userEvent.click(screen.getByRole('button', { name: 'An hour a day' }))
    await waitFor(() => expect(finish).toHaveValue('2027-01-10'))
    expect(puts(api)).toEqual([{ dailyReadingMinutes: 60 }])
  })

  it('does not follow new daily minutes while it is being saved', async () => {
    const slow = deferred()
    backend([aBook()], {}, (c) => (c.body?.plannedStart ? slow.promise : undefined))
    openPanel()
    const { start, finish } = await dates()
    setDate(start, '2027-01-01')
    await userEvent.click(screen.getByRole('button', { name: 'Save plan' }))
    await userEvent.click(screen.getByRole('button', { name: 'An hour a day' }))
    // The estimate above the dates shows that the new minutes have arrived.
    expect(await screen.findByText(/10 days at 60 min a day/)).toBeInTheDocument()
    expect(finish).toHaveValue('2027-01-20')
    await settle(slow, json(aBook({ plannedStart: '2027-01-01', plannedFinish: '2027-01-20' })))
    expect(finish).toHaveValue('2027-01-20')
  })

  it('is filled in when the estimate arrives after the start date', async () => {
    backend([aBook({ pageCount: null })])
    const user = open('/shelves?book=b1')
    const { start, finish } = await dates()
    setDate(start, '2027-01-01')
    expect(finish).toHaveValue('')
    await user.type(screen.getByLabelText('Page count'), '600')
    await user.click(screen.getByRole('button', { name: 'Save pages' }))
    await waitFor(() => expect(finish).toHaveValue('2027-01-20'))
  })

  it('is empty while the start is, unless it was chosen by hand or saved', async () => {
    const api = backend([aBook()])
    const user = open('/shelves?book=b1')
    const { start, finish } = await dates()
    const save = screen.getByRole('button', { name: 'Save plan' })
    setDate(start, '2027-01-01')
    setDate(start, '')
    expect(finish).toHaveValue('')
    expect(save).toBeDisabled()
    setDate(start, '2027-02-01')
    expect(finish).toHaveValue('2027-02-20')
    setDate(finish, '2027-02-10')
    setDate(start, '')
    expect(finish).toHaveValue('2027-02-10')
    setDate(start, '2027-02-01')
    await user.click(save)
    await waitFor(() => expect(save).toHaveTextContent('Save plan'))
    setDate(start, '')
    expect(finish).toHaveValue('2027-02-10')
    expect(puts(api)).toEqual([{ plannedStart: '2027-02-01', plannedFinish: '2027-02-10' }])
  })

  it('leaves a finish date chosen by hand alone', async () => {
    backend([aBook()])
    const user = open('/shelves?book=b1')
    const { start, finish } = await dates()
    setDate(start, '2027-01-01')
    setDate(finish, '2027-01-15')
    await savePages(user, '300')
    expect(finish).toHaveValue('2027-01-15')
  })

  it('holds still while it is being saved, and follows again if that fails', async () => {
    const slow = deferred()
    backend([aBook()], {}, (c) => (c.body?.plannedStart ? slow.promise : undefined))
    const user = open('/shelves?book=b1')
    const { start, finish } = await dates()
    setDate(start, '2027-01-01')
    await user.click(screen.getByRole('button', { name: 'Save plan' }))
    expect(finish).toHaveValue('2027-01-20')
    slow.resolve(json({ code: 'X', message: 'boom' }, 500))
    expect(await screen.findByText('boom')).toBeInTheDocument()
    await savePages(user, '300')
    expect(finish).toHaveValue('2027-01-10')
  })
})

describe('book panel shelf', () => {
  it('drops the error of a change that a newer one has replaced', async () => {
    const first = deferred()
    backend([aBook()], {}, (c) => (c.body?.shelf === 'finished' ? first.promise : undefined))
    const user = open('/shelves?book=b1')
    const shelf = await screen.findByLabelText('Shelf')
    await user.selectOptions(shelf, 'finished')
    await user.selectOptions(shelf, 'want-to-read')
    await settle(first, failure())
    await waitFor(() => expect(shelf).toHaveValue('want-to-read'))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('shows the error of the latest change', async () => {
    backend([aBook()], {}, (c) => (c.body?.shelf ? failure() : undefined))
    const user = open('/shelves?book=b1')
    const shelf = await screen.findByLabelText('Shelf')
    await user.selectOptions(shelf, 'finished')
    expect(await screen.findByRole('alert')).toHaveTextContent('boom')
    expect(shelf).toHaveValue('reading')
  })
})

describe('daily minutes form', () => {
  it('keeps what was typed while a save was running', async () => {
    const slow = deferred()
    backend([], {}, (c) => (c.method === 'PUT' ? slow.promise : undefined))
    signIn('u1')
    render(
      <AuthProvider>
        <DailyMinutesForm label="Minutes" />
      </AuthProvider>,
    )
    const minutes = screen.getByLabelText('Minutes')
    await waitFor(() => expect(minutes).toHaveValue(30))
    setDate(minutes, '45')
    await userEvent.click(screen.getByRole('button', { name: 'Save minutes' }))
    setDate(minutes, '60')
    await settle(slow, json(aUser({ dailyReadingMinutes: 45 })))
    expect(minutes).toHaveValue(60)
    expect(screen.queryByText('Saved.')).not.toBeInTheDocument()
  })
})

describe('book panel rating', () => {
  const stars = () => within(screen.getByRole('group', { name: 'Your rating' }))
  const filled = () =>
    stars().getAllByRole('button', { name: /star/ }).filter((b) => b.querySelector('[fill="currentColor"]')).length

  it('clears the rating by keyboard, keeps the focus and refreshes the average', async () => {
    const api = backend([aBook({ googleBookId: 'g1', rating: 3 })])
    const user = open('/shelves?book=b1')
    const clear = await screen.findByRole('button', { name: 'Clear rating' })
    await waitFor(() => expect(api.count('GET', '/api/books/g1/ratings')).toBe(1))
    clear.focus()
    await user.keyboard('{Enter}')
    expect(clear).not.toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'Your rating' })).toHaveFocus()
    await waitFor(() => expect(api.count('GET', '/api/books/g1/ratings')).toBe(2))
    expect(api.count('DELETE', '/api/books/b1/rating')).toBe(1)
    expect(filled()).toBe(0)
  })

  it('clears the rating when the current star is clicked', async () => {
    const api = backend([aBook({ rating: 3 })])
    const user = open('/shelves?book=b1')
    await user.click(await screen.findByRole('button', { name: '3 stars' }))
    await waitFor(() => expect(api.count('DELETE', '/api/books/b1/rating')).toBe(1))
    expect(puts(api)).toEqual([])
    expect(screen.queryByRole('button', { name: 'Clear rating' })).not.toBeInTheDocument()
  })

  it('shows the cleared rating at once, and puts it back with an error when that fails', async () => {
    const slow = deferred()
    backend([aBook({ rating: 3 })], {}, (c) => (c.method === 'DELETE' ? slow.promise : undefined))
    const user = open('/shelves?book=b1')
    await user.click(await screen.findByRole('button', { name: 'Clear rating' }))
    expect(filled()).toBe(0)
    slow.resolve(json({ code: 'X', message: 'boom' }, 500))
    expect(await screen.findByRole('alert')).toHaveTextContent('boom')
    await waitFor(() => expect(filled()).toBe(3))
    expect(screen.getByRole('button', { name: 'Clear rating' })).toBeInTheDocument()
  })

  it('keeps showing the last choice while earlier ones are still being saved', async () => {
    const first = deferred()
    const clearing = deferred()
    const last = deferred()
    let saves = 0
    const api = backend([aBook()], {}, (c) => {
      if (c.method === 'DELETE') return clearing.promise
      if (c.method === 'PUT') return ++saves === 1 ? first.promise : last.promise
      return undefined
    })
    const user = open('/shelves?book=b1')
    const three = await screen.findByRole('button', { name: '3 stars' })
    await user.click(three)
    await user.click(three)
    await user.click(three)
    expect(filled()).toBe(3)
    await settle(first, json(aBook({ rating: 3 })))
    expect(api.count('DELETE', '/api/books/b1/rating')).toBe(1)
    expect(filled()).toBe(3)
    await settle(clearing, json(aBook()))
    expect(puts(api)).toEqual([{ rating: 3 }, { rating: 3 }])
    expect(filled()).toBe(3)
    await settle(last, json(aBook({ rating: 3 })))
    expect(filled()).toBe(3)
  })

  it('shows an error only when the latest change failed', async () => {
    const first = deferred()
    backend([aBook()], {}, (c) => {
      if (c.body?.rating === 3) return first.promise
      return c.body?.rating === 5 ? failure() : undefined
    })
    const user = open('/shelves?book=b1')
    await user.click(await screen.findByRole('button', { name: '3 stars' }))
    await user.click(screen.getByRole('button', { name: '4 stars' }))
    await settle(first, failure())
    await waitFor(() => expect(filled()).toBe(4))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '5 stars' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('boom')
    expect(filled()).toBe(4)
  })
})

const confirmEmail = 'Current password, to confirm the new email'
const wrongPassword = () =>
  json({ code: 'INVALID_CURRENT_PASSWORD', message: 'Wrong password', validationErrors: null }, 400)

describe('change password', () => {
  const path = '/api/users/me/password'
  const fields = async () => ({
    current: await screen.findByLabelText('Current password'),
    next: screen.getByLabelText('New password'),
    submit: screen.getByRole('button', { name: 'Change password' }),
  })

  it('stores the new tokens, clears the fields and keeps the user logged in', async () => {
    const api = backend([], {}, (c) => (c.path === path ? json(tokens('u1', 'new')) : undefined))
    const user = open('/profile')
    const { current, next, submit } = await fields()
    expect(current).toHaveAttribute('autocomplete', 'current-password')
    expect(next).toHaveAttribute('autocomplete', 'new-password')
    await user.type(current, 'old-password')
    await user.type(next, 'new-password')
    await user.click(submit)
    expect(await screen.findByText('Password changed.')).toHaveAttribute('role', 'status')
    expect(puts(api)).toEqual([{ currentPassword: 'old-password', newPassword: 'new-password' }])
    expect(current).toHaveValue('')
    expect(next).toHaveValue('')
    expect(localStorage.getItem('shelflife.accessToken')).toBe(token('u1', 'new'))
    expect(localStorage.getItem('shelflife.refreshToken')).toBe('r-u1-new')
  })

  it('checks both fields before sending, and shows the new password on request', async () => {
    const api = backend([])
    const user = open('/profile')
    const { current, next, submit } = await fields()
    await user.type(next, 'short')
    await user.click(submit)
    expect(current).toHaveAccessibleDescription('Enter your current password.')
    expect(next).toHaveAccessibleDescription(/8 to 72/)
    expect(current).toHaveFocus()
    expect(puts(api)).toEqual([])
    expect(next).toHaveAttribute('type', 'password')
    await user.click(screen.getByRole('button', { name: 'Show password' }))
    expect(next).toHaveAttribute('type', 'text')
  })

  it('shows the backend’s errors under their fields, and keeps the old tokens', async () => {
    let answer = wrongPassword
    backend([], {}, (c) => (c.path === path ? answer() : undefined))
    const user = open('/profile')
    const { current, next, submit } = await fields()
    await user.type(current, 'wrong')
    await user.type(next, 'new-password')
    await user.click(submit)
    await waitFor(() => expect(current).toHaveAccessibleDescription('Wrong password'))
    expect(localStorage.getItem('shelflife.accessToken')).toBe(token('u1'))
    answer = () =>
      json({ code: 'VALIDATION_ERROR', message: 'x', validationErrors: { newPassword: 'Too common' } }, 400)
    await user.click(submit)
    await waitFor(() => expect(next).toHaveAccessibleDescription('Too common'))
  })
})

describe('profile', () => {
  it('shows the address as it was saved, and does not ask for the password again', async () => {
    const slow = deferred()
    let saves = 0
    backend([], {}, (c) => {
      if (c.method !== 'PUT') return undefined
      return ++saves === 1 ? json(aUser({ email: c.body.email.toLowerCase() })) : slow.promise
    })
    const user = open('/profile')
    const email = await screen.findByLabelText('Email')
    setDate(email, 'Ann@New.com')
    await user.type(screen.getByLabelText(confirmEmail), 'old-password{Enter}')
    expect(await screen.findByText('Profile updated.')).toBeInTheDocument()
    expect(email).toHaveValue('ann@new.com')
    expect(screen.queryByLabelText(confirmEmail)).not.toBeInTheDocument()
    // What is typed during a save is newer than its answer.
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    setDate(email, 'Next@New.com')
    await settle(slow, json(aUser({ email: 'ann@new.com' })))
    expect(email).toHaveValue('Next@New.com')
  })

  it('requires an email address, and counts spaces as blank', async () => {
    const api = backend([])
    const user = open('/profile')
    const email = await screen.findByLabelText('Email')
    expect(email).toBeRequired()
    for (const blank of ['', '   ']) {
      setDate(email, blank)
      await user.click(screen.getByRole('button', { name: 'Save changes' }))
      expect(screen.getByRole('alert')).toHaveTextContent('Enter your email address')
      expect(email).toHaveFocus()
      expect(email).toBeInvalid()
    }
    expect(puts(api)).toEqual([])
    await user.type(email, 'new@example.test')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    await user.type(screen.getByLabelText(confirmEmail), 'old-password')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByText('Profile updated.')).toBeInTheDocument()
    expect(puts(api)).toEqual([{ email: 'new@example.test', displayName: 'One', currentPassword: 'old-password' }])
  })

  it('asks for the current password only while the email differs from the saved one', async () => {
    const api = backend([])
    const user = open('/profile')
    const email = await screen.findByLabelText('Email')
    expect(screen.queryByLabelText(confirmEmail)).not.toBeInTheDocument()
    setDate(email, 'new@example.test')
    const password = screen.getByLabelText(confirmEmail)
    expect(password).toBeRequired()
    expect(password).toHaveAttribute('autocomplete', 'current-password')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(password).toHaveFocus()
    expect(password).toHaveAccessibleDescription(/Enter your current password/)
    expect(puts(api)).toEqual([])
    await user.type(password, 'old-password')
    setDate(email, 'u1@example.test')
    expect(password).not.toBeInTheDocument()
    setDate(email, 'new@example.test')
    expect(screen.getByLabelText(confirmEmail)).toHaveValue('')
    setDate(email, 'u1@example.test')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByText('Profile updated.')).toBeInTheDocument()
    expect(puts(api)).toEqual([{ displayName: 'One' }])
  })

  it('shows a wrong current password under its field, and clears the field once it is accepted', async () => {
    backend([], {}, (c) => (c.method === 'PUT' && c.body.currentPassword !== 'right' ? wrongPassword() : undefined))
    const user = open('/profile')
    const email = await screen.findByLabelText('Email')
    setDate(email, 'new@example.test')
    const password = screen.getByLabelText(confirmEmail)
    await user.type(password, 'wrong')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(password).toHaveAccessibleDescription('Wrong password'))
    expect(password).toHaveFocus()
    await user.clear(password)
    await user.type(password, 'right{Enter}')
    expect(await screen.findByText('Profile updated.')).toBeInTheDocument()
    setDate(email, 'newer@example.test')
    expect(screen.getByLabelText(confirmEmail)).toHaveValue('')
  })

  it('shows the backend’s errors next to their fields', async () => {
    const validationErrors = { email: 'Email must be valid', displayName: 'Display name must be at most 100 characters' }
    backend([], {}, (c) =>
      c.method === 'PUT' ? json({ code: 'VALIDATION_ERROR', message: 'Validation failed', validationErrors }, 400) : undefined,
    )
    const user = open('/profile')
    await user.click(await screen.findByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(screen.getByLabelText('Email')).toHaveAccessibleDescription('Email must be valid'))
    expect(screen.getByLabelText('Display name')).toHaveAccessibleDescription(validationErrors.displayName)
    expect(screen.queryByText('Validation failed')).not.toBeInTheDocument()
  })

  it('shows other failures as a general error', async () => {
    backend([], {}, (c) =>
      c.method === 'PUT'
        ? json({ code: 'DUPLICATE_EMAIL', message: 'Email is taken', validationErrors: null }, 409)
        : undefined,
    )
    const user = open('/profile')
    await user.click(await screen.findByRole('button', { name: 'Save changes' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Email is taken')
  })
})

describe('reading test', () => {
  const wait = (seconds: number) => vi.setSystemTime(Date.now() + seconds * 1000)
  const withTest = (books: BookResponse[] = []) =>
    backend(books, { wordsPerMinute: null, dailyReadingMinutes: null }, (c) => {
      if (c.path === '/api/reading-tests/start') return json(aTest())
      if (c.path === '/api/reading-tests/t1/complete') return json(aTest({ status: 'SCORED', wordsPerMinute: 300 }))
      return undefined
    })

  it('times the passage, saves the speed and shows the result with an empty library', async () => {
    const api = withTest()
    const user = open('/reading-test')
    await user.click(await screen.findByRole('button', { name: 'Start' }))
    expect(await screen.findByRole('group', { name: /Passage to read/ })).toHaveTextContent('Words')
    wait(60)
    await user.click(screen.getByRole('button', { name: 'Stop when finished' }))
    expect(screen.getByText('60s')).toBeInTheDocument()
    expect(screen.queryByText(/for this passage/)).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Save my reading speed' }))
    expect(await screen.findByText(/words a minute/)).toHaveTextContent('300 words a minute')
    expect(screen.getByText(/Books you are reading or want to read get their estimate here/)).toBeInTheDocument()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
    expect(api.calls.filter((c) => c.path.endsWith('/complete')).map((c) => c.body)).toEqual([{ sampleReadSeconds: 60 }])
  })

  it('confirms saved minutes on the results page until they are edited', async () => {
    const api = withTest([aBook()])
    const user = open('/reading-test')
    await user.click(await screen.findByRole('button', { name: 'Start' }))
    wait(60)
    await user.click(await screen.findByRole('button', { name: 'Stop when finished' }))
    await user.click(screen.getByRole('button', { name: 'Save my reading speed' }))
    const minutes = await screen.findByLabelText('How many minutes can you read per day?')
    const form = within(minutes.closest('form')!)
    expect(form.queryByRole('status')).not.toBeInTheDocument()
    await user.type(minutes, '30{Enter}')
    expect(await form.findByRole('status')).toHaveTextContent('Saved.')
    expect(minutes).toHaveFocus()
    expect(screen.getByRole('columnheader', { name: 'Days' })).toBeInTheDocument()
    expect(puts(api)).toEqual([{ dailyReadingMinutes: 30 }])
    await user.type(minutes, '0')
    expect(form.queryByRole('status')).not.toBeInTheDocument()
  })

  it('warns about a time that is too quick or too slow for the passage', async () => {
    withTest()
    const user = open('/reading-test')
    await user.click(await screen.findByRole('button', { name: 'Start' }))
    wait(5)
    await user.click(await screen.findByRole('button', { name: 'Stop when finished' }))
    expect(screen.getByText(/very quick for this passage/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Read it again' }))
    wait(600)
    await user.click(screen.getByRole('button', { name: 'Stop when finished' }))
    expect(screen.getByText('600s')).toBeInTheDocument()
    expect(screen.getByText(/very slow for this passage/)).toBeInTheDocument()
  })
})
