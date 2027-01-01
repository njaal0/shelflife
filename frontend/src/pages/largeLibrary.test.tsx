import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { expect, it, vi } from 'vitest'
import App from '../App'
import { spineHeight } from '../lib/spine'
import { aBook, aUser, fakeApi, json, page, signIn } from '../test/fakeApi'

vi.mock('../lib/spine', async (original) => {
  const actual = await original<typeof import('../lib/spine')>()
  return { ...actual, spineHeight: vi.fn(actual.spineHeight) }
})

it('renders only the two spines that change when another book is selected', async () => {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('min-width'), media: query, addEventListener() {}, removeEventListener() {},
  }))
  const books = Array.from({ length: 50 }, (_, i) => aBook({ id: `b${i}`, title: `Book ${i}` }))
  fakeApi(({ path }) => {
    if (path === '/api/users/me') return json(aUser())
    return json(page(path === '/api/shelves' ? books : []))
  })
  signIn('u1')
  render(
    <MemoryRouter initialEntries={['/shelves']}>
      <App />
    </MemoryRouter>,
  )
  const other = await screen.findByRole('button', { name: 'Book 30' })
  vi.mocked(spineHeight).mockClear()
  await userEvent.click(other)
  expect(other).toHaveAttribute('aria-pressed', 'true')
  expect(vi.mocked(spineHeight).mock.calls.map(([book]) => book.title).sort()).toEqual(['Book 0', 'Book 30'])
})
