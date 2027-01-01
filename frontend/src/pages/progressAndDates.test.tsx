import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import type { BookResponse, UserResponse } from '../api/types'
import { aBook, aUser, deferred, fakeApi, json, page, signIn, tokens, type Call } from '../test/fakeApi'

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2027, 0, 20, 23, 30))
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false, media: query, addEventListener() {}, removeEventListener() {},
  }))
  window.scrollTo = () => {}
  Element.prototype.scrollIntoView = () => {}
})

/** Keeps the contract for dates: each endpoint changes its own two fields and no others. */
function backend(
  books: BookResponse[],
  user: Partial<UserResponse> = {},
  override: (call: Call) => Response | Promise<Response> | undefined = () => undefined,
) {
  const api = fakeApi((call) => {
    const special = override(call)
    if (special) return special
    const { method, path, body } = call
    if (path === '/api/users/me') return json(aUser(user))
    if (path === '/api/shelves') return json(page(books))
    if (path === '/api/reading-tests') return json(page([]))
    if (path.endsWith('/ratings')) return json({ averageRating: null, ratingCount: 0, distribution: {} })
    const [, , , id, action] = path.split('/')
    const index = books.findIndex((b) => b.id === id)
    const change = (to: Partial<BookResponse>) => json((books[index] = { ...books[index], ...to }))
    if (method === 'PUT' && !action) return change(body)
    if (method === 'PUT' && action === 'schedule') {
      return change({ plannedStart: body.plannedStart, plannedFinish: body.plannedFinish })
    }
    if (method === 'PUT' && action === 'reading-dates') {
      return change({ startedAt: body.startedAt, finishedAt: body.finishedAt })
    }
    if (method === 'DELETE' && action === 'schedule') return change({ plannedStart: null, plannedFinish: null })
    throw new Error(`unexpected ${method} ${path}`)
  })
  const changes = () => api.calls.filter((c) => c.method !== 'GET').map((c) => [c.method, c.path, c.body])
  return { ...api, changes }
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

const setValue = (input: HTMLElement, value: string) => fireEvent.change(input, { target: { value } })
const SCHEDULE = '/api/books/b1/schedule'
const READING_DATES = '/api/books/b1/reading-dates'

describe('current page', () => {
  const planned = { plannedStart: '2027-01-01', plannedFinish: '2027-01-23' }

  it('is saved with Enter, and shows what is left and how that compares to the plan', async () => {
    const { changes } = backend([aBook(planned)])
    const user = open('/shelves?book=b1')
    const input = await screen.findByLabelText('Current page')
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument()
    await user.type(input, '420{Enter}')
    const progress = within(screen.getByRole('region', { name: 'Reading progress' }))
    expect(await progress.findByText('About 6 days left, 2 days behind plan')).toHaveAttribute('role', 'status')
    const bar = progress.getByRole('progressbar', { name: 'Pages read' })
    expect(bar).toHaveAttribute('aria-valuenow', '420')
    expect(bar).toHaveAttribute('aria-valuemax', '600')
    expect(bar).toHaveAttribute('aria-valuetext', '420 of 600 pages')
    expect(input).toHaveFocus()
    expect(changes()).toEqual([['PUT', '/api/books/b1', { currentPage: 420 }]])
  })

  it('rejects a page that is not in the book', async () => {
    const { changes } = backend([aBook({ currentPage: 5 })])
    const user = open('/shelves?book=b1')
    const input = await screen.findByLabelText('Current page')
    for (const bad of ['601', '-1', '']) {
      setValue(input, bad)
      await user.click(screen.getByRole('button', { name: 'Save page' }))
      expect(input).toHaveAccessibleDescription(/from 0 to 600/)
      expect(input).toBeInvalid()
    }
    expect(changes()).toEqual([])
  })

  it('keeps a page typed while a save is running, and shows why a save failed', async () => {
    const slow = deferred()
    backend([aBook()], {}, (c) => (c.body?.currentPage === 10 ? slow.promise : undefined))
    const user = open('/shelves?book=b1')
    const input = await screen.findByLabelText('Current page')
    await user.type(input, '10{Enter}')
    setValue(input, '20')
    await act(async () => slow.resolve(json({ code: 'X', message: 'boom' }, 400)))
    expect(await screen.findByText('boom')).toBeInTheDocument()
    expect(input).toHaveValue(20)
  })

  it('shows only the pages left without a reading speed, and no total without a page count', async () => {
    backend([aBook({ currentPage: 599 }), aBook({ id: 'b2', title: 'Second', pageCount: null, currentPage: 7 })], {
      wordsPerMinute: null,
    })
    const user = open('/shelves?book=b1')
    expect(await screen.findByText('1 page left')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /^Second/ }))
    expect(screen.getByLabelText('Current page')).toHaveValue(7)
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument()
  })

  it('asks for a correction when the page is past the end, as after lowering the page count', async () => {
    backend([aBook({ currentPage: 300, pageCount: 50 })])
    open('/shelves?book=b1')
    expect(await screen.findByText(/This is past the last page/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Move to Finished' })).not.toBeInTheDocument()
  })

  it('offers to move a book to Finished on its last page, and then to date it', async () => {
    const { changes } = backend([aBook({ currentPage: 590, startedAt: '2027-01-02' })])
    const user = open('/shelves?book=b1')
    const input = await screen.findByLabelText('Current page')
    setValue(input, '600')
    await user.type(input, '{Enter}')
    const move = await screen.findByRole('button', { name: 'Move to Finished' })
    expect(changes()).toHaveLength(1)
    await user.click(move)
    const finished = await screen.findByRole('button', { name: 'Finished today' })
    expect(screen.queryByLabelText('Current page')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Shelf')).toHaveFocus()
    expect(changes()).toHaveLength(2)
    await user.click(finished)
    await waitFor(() => expect(screen.getByLabelText('Finished')).toHaveValue('2027-01-20'))
    expect(finished).not.toBeInTheDocument()
    expect(screen.getByRole('form', { name: 'Your reading' })).toHaveFocus()
    expect(changes().slice(1)).toEqual([
      ['PUT', '/api/books/b1', { shelf: 'finished' }],
      ['PUT', READING_DATES, { startedAt: '2027-01-02', finishedAt: '2027-01-20' }],
    ])
  })
})

describe('dates in the book panel', () => {
  const PLAN = ['Planned start', 'Planned finish']
  const shown = () =>
    [...PLAN, 'Started', 'Finished'].filter((label) => screen.queryByLabelText(label, { selector: 'input' }))

  it.each([
    ['want-to-read', {}, PLAN],
    ['want-to-read', { startedAt: '2026-01-01' }, [...PLAN, 'Started']],
    ['reading', {}, [...PLAN, 'Started']],
    ['reading', { finishedAt: '2026-01-01' }, [...PLAN, 'Started', 'Finished']],
    ['finished', {}, ['Started', 'Finished']],
    ['finished', { plannedStart: '2026-01-01' }, [...PLAN, 'Started', 'Finished']],
  ] as const)('on %s with %o saved are the ones that make sense', async (shelf, saved, expected) => {
    backend([aBook({ shelf, ...saved })])
    open('/shelves?book=b1')
    await screen.findByLabelText('Shelf')
    expect(shown()).toEqual(expected)
  })

  it('sets the start to today on request, in local time', async () => {
    vi.stubEnv('TZ', 'America/New_York')
    vi.setSystemTime(new Date(2027, 0, 20, 23, 30))
    const { changes } = backend([aBook()])
    const user = open('/shelves?book=b1')
    const button = await screen.findByRole('button', { name: 'Started today' })
    expect(screen.queryByRole('button', { name: 'Finished today' })).not.toBeInTheDocument()
    await user.click(button)
    await waitFor(() => expect(screen.getByLabelText('Started')).toHaveValue('2027-01-20'))
    expect(button).not.toBeInTheDocument()
    expect(changes()).toEqual([['PUT', READING_DATES, { startedAt: '2027-01-20', finishedAt: null }]])
  })

  it('never fills in an actual date by itself', async () => {
    const { changes } = backend([aBook({ shelf: 'want-to-read' })])
    const user = open('/shelves?book=b1')
    const shelf = await screen.findByLabelText('Shelf')
    await user.selectOptions(shelf, 'reading')
    await waitFor(() => expect(screen.getByLabelText('Started')).toHaveValue(''))
    await user.selectOptions(shelf, 'finished')
    setValue(await screen.findByLabelText('Finished'), '')
    setValue(screen.getByLabelText('Started'), '2019-05-01')
    expect(screen.getByLabelText('Finished')).toHaveValue('')
    await user.click(screen.getByRole('button', { name: 'Save dates' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save dates' })).toBeDisabled())
    expect(changes()).toEqual([
      ['PUT', '/api/books/b1', { shelf: 'reading' }],
      ['PUT', '/api/books/b1', { shelf: 'finished' }],
      ['PUT', READING_DATES, { startedAt: '2019-05-01', finishedAt: null }],
    ])
  })

  it('does not save a finish date that was typed on a shelf that shows it, once it is hidden', async () => {
    const { changes } = backend([aBook({ shelf: 'finished', startedAt: '2026-05-01' })])
    const user = open('/shelves?book=b1')
    setValue(await screen.findByLabelText('Finished'), '2026-04-01')
    await user.selectOptions(screen.getByLabelText('Shelf'), 'reading')
    await waitFor(() => expect(screen.queryByLabelText('Finished')).not.toBeInTheDocument())
    expect(screen.getByRole('button', { name: 'Save dates' })).toBeDisabled()
    setValue(screen.getByLabelText('Started'), '2026-05-02')
    await user.click(screen.getByRole('button', { name: 'Save dates' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save dates' })).toBeDisabled())
    expect(changes().at(-1)).toEqual(['PUT', READING_DATES, { startedAt: '2026-05-02', finishedAt: null }])
  })

  it('rejects an actual finish before the start', async () => {
    const { changes } = backend([aBook({ shelf: 'finished', startedAt: '2027-02-01' })])
    const user = open('/shelves?book=b1')
    await user.click(await screen.findByRole('button', { name: 'Finished today' }))
    expect(screen.getByRole('alert')).toHaveTextContent('can’t be before the start date')
    expect(changes()).toEqual([])
  })

  const everything = {
    plannedStart: '2027-01-01', plannedFinish: '2027-01-10', startedAt: '2027-01-02', finishedAt: '2027-01-12',
  }

  it('clears one date of a pair, or both, in a single request', async () => {
    const { changes } = backend([aBook({ shelf: 'finished', ...everything })])
    const user = open('/shelves?book=b1')
    setValue(await screen.findByLabelText('Planned start'), '')
    await user.click(screen.getByRole('button', { name: 'Save plan' }))
    await waitFor(() => expect(changes()).toHaveLength(1))
    await user.click(screen.getByRole('button', { name: 'Clear dates' }))
    await waitFor(() => expect(screen.getByLabelText('Started')).toHaveValue(''))
    expect(screen.getByLabelText('Planned finish')).toHaveValue('2027-01-10')
    await user.click(screen.getByRole('button', { name: 'Clear plan' }))
    await waitFor(() => expect(screen.queryByLabelText('Planned finish')).not.toBeInTheDocument())
    expect(changes()).toEqual([
      ['PUT', SCHEDULE, { plannedStart: null, plannedFinish: '2027-01-10' }],
      ['PUT', READING_DATES, { startedAt: null, finishedAt: null }],
      ['PUT', SCHEDULE, { plannedStart: null, plannedFinish: null }],
    ])
  })
})

describe('calendar', () => {
  const actual = { startedAt: '2027-01-04', finishedAt: '2027-01-15' }
  const plan = { plannedStart: '2027-01-04', plannedFinish: '2027-01-12' }
  const list = () => within(screen.getByRole('region', { name: 'On the calendar' }))
  const bars = (kind: string) =>
    [...document.querySelectorAll(`.calendar-week .calendar-event-${kind}`)].map((bar) => bar.textContent)

  it('plans and removes a plan without touching the actual dates', async () => {
    const books = [aBook({ shelf: 'finished', ...actual })]
    const { changes } = backend(books)
    const user = open('/calendar')
    const button = await screen.findByRole('button', { name: 'Add to calendar' })
    setValue(screen.getByLabelText('Start date'), '2027-01-04')
    setValue(screen.getByLabelText('Finish date'), '2027-01-12')
    await user.click(button)
    expect(await list().findByText('Planned 4 Jan to 12 Jan')).toBeInTheDocument()
    expect(list().getByText('Read 4 Jan to 15 Jan')).toBeInTheDocument()
    expect(books[0]).toMatchObject({ ...actual, ...plan })
    const remove = list().getByRole('button', { name: 'Remove plan for First' })
    await user.click(remove)
    await waitFor(() => expect(remove).not.toBeInTheDocument())
    expect(list().getByText('Read 4 Jan to 15 Jan')).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'On the calendar' })).toHaveFocus()
    expect(books[0]).toMatchObject({ ...actual, plannedStart: null, plannedFinish: null })
    // Not even by sending them back unchanged, which could undo a change made elsewhere.
    expect(changes()).toEqual([
      ['PUT', SCHEDULE, plan],
      ['DELETE', SCHEDULE, undefined],
    ])
  })

  it('shows both spans of a book, and says which is which', async () => {
    backend([aBook({ shelf: 'finished', ...actual, ...plan })])
    open('/calendar')
    await screen.findByRole('region', { name: 'On the calendar' })
    expect(bars('planned')).toEqual(['First, planned 4 Jan to 12 Jan', 'First, planned 4 Jan to 12 Jan'])
    expect(bars('actual')).toEqual(['First, read 4 Jan to 15 Jan', 'First, read 4 Jan to 15 Jan'])
  })

  it('shows one bar when the plan was followed to the day', async () => {
    backend([aBook({ shelf: 'finished', ...plan, startedAt: plan.plannedStart, finishedAt: plan.plannedFinish })])
    open('/calendar')
    expect(await screen.findByText('Read 4 Jan to 12 Jan, as planned')).toBeInTheDocument()
    expect(bars('planned')).toEqual([])
    expect(bars('actual')).toHaveLength(2)
    expect(list().getByRole('button', { name: 'Remove plan for First' })).toBeInTheDocument()
  })

  it('lists finished books only in the months they were read in, and the rest always', async () => {
    backend([
      aBook({ id: 'old', title: 'Old', shelf: 'finished', finishedAt: '2026-11-20' }),
      aBook({ id: 'older', title: 'Older', shelf: 'finished', finishedAt: '2020-05-20' }),
      aBook({ id: 'planned', title: 'Planned', plannedStart: '2020-01-01', plannedFinish: '2020-01-02' }),
    ])
    const user = open('/calendar')
    await screen.findByRole('region', { name: 'On the calendar' })
    const titles = () => list().queryAllByRole('listitem').map((item) => item.querySelector('.scheduled-title')!.textContent)
    expect(titles()).toEqual(['Planned'])
    expect(list().getByText('2 finished books are in other months.')).toBeInTheDocument()
    while (!screen.queryByRole('heading', { name: 'November 2026' })) {
      await user.click(screen.getByRole('button', { name: 'Previous month' }))
    }
    expect(titles()).toEqual(['Planned', 'Old'])
    expect(list().getByText('1 finished book is in other months.')).toBeInTheDocument()
  })

  it('draws a book up to today only while it is being read', async () => {
    backend([
      aBook({ startedAt: '2027-01-11' }),
      aBook({ id: 'b2', title: 'Second', shelf: 'want-to-read', startedAt: '2027-01-11' }),
      aBook({ id: 'b3', title: 'Third', shelf: 'finished', finishedAt: '2027-01-11' }),
    ])
    open('/calendar')
    expect(await screen.findByText('Reading since 11 Jan')).toBeInTheDocument()
    const columns = [...document.querySelectorAll<HTMLElement>('.calendar-week .calendar-event')].map((bar) => [
      bar.textContent,
      bar.style.gridColumn,
    ])
    // Two weeks from a Monday, the second up to Wednesday the 20th.
    expect(columns).toEqual([
      ['First, reading since 11 Jan', '1 / 8'],
      ['Second, started 11 Jan', '1 / 2'],
      ['Third, finished 11 Jan', '1 / 2'],
      ['First, reading since 11 Jan', '1 / 4'],
    ])
    expect(list().queryByRole('button', { name: /Remove/ })).not.toBeInTheDocument()
  })
})

describe('reading speed card', () => {
  it.each([
    [420, 'about 6 days left'],
    [null, 'about 20 days'],
    [600, 'last page reached'],
  ])('on page %s says "%s"', async (currentPage, expected) => {
    backend([aBook({ currentPage })])
    open('/shelves')
    const card = within(await screen.findByRole('region', { name: 'Reading speed' }))
    expect(card.getByText(expected)).toBeInTheDocument()
  })
})

describe('when the account can’t be loaded', () => {
  const unauthorized = () => json({ code: 'UNAUTHORIZED', message: 'no' }, 401)

  it.each(['/shelves', '/'])('keeps the user logged in on %s, and loads it on request', async (url) => {
    let down = true
    backend([aBook()], {}, (c) => {
      if (!down) return undefined
      return c.path === '/api/auth/refresh' ? json({ code: 'X', message: 'down' }, 503) : unauthorized()
    })
    const user = open(url)
    expect(await screen.findByRole('alert')).toHaveTextContent('You are still logged in')
    expect(localStorage.getItem('shelflife.refreshToken')).toBe('r-u1-a')
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    down = false
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('heading', { name: 'Your library' })).toBeInTheDocument()
  })

  it('does not ask a new user to register again', async () => {
    let down = true
    const api = backend([], {}, (c) => {
      if (c.path === '/api/auth/register') return json(tokens('u1'), 201)
      return down && c.path === '/api/users/me' ? json({ code: 'X', message: 'down' }, 503) : undefined
    })
    render(
      <MemoryRouter initialEntries={['/register']}>
        <App />
      </MemoryRouter>,
    )
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText('Email'), 'u1@example.test')
    await user.type(screen.getByLabelText('Password'), 'secret-password')
    await user.click(screen.getByRole('button', { name: 'Create account' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load your account')
    down = false
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('heading', { name: 'Your library' })).toBeInTheDocument()
    expect(api.count('POST', '/api/auth/register')).toBe(1)
  })

  it('asks for a login when the session is over', async () => {
    backend([], {}, unauthorized)
    open('/shelves')
    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeInTheDocument()
    expect(localStorage.getItem('shelflife.refreshToken')).toBeNull()
  })
})
