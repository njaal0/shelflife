import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StrictMode } from 'react'
import { BrowserRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import { aUser, fakeApi, json, page, signIn, type Call } from '../test/fakeApi'

beforeEach(() => {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false, media: query, addEventListener() {}, removeEventListener() {},
  }))
})

const REQUEST = '/api/auth/password-reset/request'
const CONFIRM = '/api/auth/password-reset/confirm'
const failure = (status: number, code: string, validationErrors: Record<string, string> | null = null) =>
  json({ code, message: `message for ${code}`, timestamp: '', validationErrors }, status)

function backend(answer: (call: Call) => Response) {
  return fakeApi((call) => {
    if (call.path === '/api/users/me') return json(aUser())
    if (call.path === '/api/shelves' || call.path === '/api/reading-tests') return json(page([]))
    if (call.path === '/api/auth/logout') return new Response(null, { status: 204 })
    return answer(call)
  })
}

/** With the real router and StrictMode, as in main.tsx. */
function open(url: string) {
  window.history.replaceState(null, '', url)
  render(
    <StrictMode>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </StrictMode>,
  )
  return userEvent.setup()
}

describe('forgotten password', () => {
  const ask = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.type(await screen.findByLabelText('Email'), 'me@example.test')
    await user.click(screen.getByRole('button', { name: 'Send link' }))
  }

  it('is linked from the login page, and answers an empty 202 with a neutral message', async () => {
    const api = backend(() => new Response(null, { status: 202 }))
    const user = open('/login')
    await user.click(screen.getByRole('link', { name: 'Forgot your password?' }))
    expect(window.location.pathname).toBe('/forgot-password')
    expect(screen.getByLabelText('Email')).toHaveAttribute('autocomplete', 'email')
    await ask(user)
    expect(await screen.findByRole('status')).toHaveTextContent(
      'If there is an account for that address, we’ve sent a link. The email says how long it works.',
    )
    expect(api.calls.map((c) => [c.path, c.body])).toEqual([[REQUEST, { email: 'me@example.test' }]])
  })

  it.each([
    ['reset is unavailable', () => failure(503, 'PASSWORD_RESET_UNAVAILABLE'), /isn’t set up to send email/],
    ['there were too many requests', () => failure(429, 'RATE_LIMITED'), 'message for RATE_LIMITED'],
    ['the email is invalid', () => failure(400, 'VALIDATION_ERROR', { email: 'Email must be valid' }), 'Email must be valid'],
  ])('explains when %s', async (_, answer, message) => {
    backend(answer)
    await ask(open('/forgot-password'))
    expect(await screen.findByRole('alert')).toHaveTextContent(message)
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })
})

describe('reset link', () => {
  const choose = async (user: ReturnType<typeof userEvent.setup>, password = 'new-password') => {
    await user.type(await screen.findByLabelText('New password'), password)
    await user.click(screen.getByRole('button', { name: 'Save new password' }))
  }

  it('takes the token out of the address bar and history but still uses it', async () => {
    const api = backend(() => new Response(null, { status: 204 }))
    const entries = window.history.length
    const user = open('/reset-password#token=secret_1-2')
    expect(window.location.href).toMatch(/\/reset-password$/)
    expect(window.history.length).toBe(entries)
    expect(JSON.stringify(window.history.state)).not.toContain('secret')
    expect(screen.getByLabelText('New password')).toHaveAttribute('autocomplete', 'new-password')
    await choose(user)
    expect(await screen.findByRole('status')).toHaveTextContent('Your password has been changed')
    expect(window.location.pathname).toBe('/login')
    expect(api.calls.map((c) => [c.path, c.body])).toEqual([
      [CONFIRM, { token: 'secret_1-2', newPassword: 'new-password' }],
    ])
  })

  it('logs out whoever is logged in, once the reset has worked', async () => {
    signIn('u1')
    let ok = false
    backend(() => (ok ? new Response(null, { status: 204 }) : failure(429, 'RATE_LIMITED')))
    const user = open('/reset-password#token=secret')
    expect(await screen.findByRole('navigation', { name: 'Main' })).toBeInTheDocument()
    await choose(user)
    expect(await screen.findByRole('alert')).toHaveTextContent('message for RATE_LIMITED')
    expect(localStorage.getItem('shelflife.refreshToken')).not.toBeNull()
    ok = true
    await user.click(screen.getByRole('button', { name: 'Save new password' }))
    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: 'Main' })).not.toBeInTheDocument()
    expect(localStorage.getItem('shelflife.accessToken')).toBeNull()
    expect(localStorage.getItem('shelflife.refreshToken')).toBeNull()
  })

  it('offers a new link when the token is refused, and accepts that one in the same tab', async () => {
    const api = backend((c) =>
      c.body.token === 'good' ? new Response(null, { status: 204 }) : failure(400, 'INVALID_RESET_TOKEN'),
    )
    const user = open('/reset-password#token=old')
    await choose(user)
    const heading = await screen.findByRole('heading', { name: 'This link doesn’t work' })
    expect(heading).toHaveFocus()
    expect(screen.getByRole('link', { name: 'Request a new link' })).toHaveAttribute('href', '/forgot-password')
    act(() => {
      window.location.hash = '#token=good'
    })
    await choose(user)
    await waitFor(() => expect(window.location.pathname).toBe('/login'))
    expect(api.calls.map((c) => c.body.token)).toEqual(['old', 'good'])
  })

  it.each(['/reset-password', '/reset-password#token='])('offers a new link when there is no token in %s', (url) => {
    backend(() => failure(500, 'X'))
    open(url)
    expect(screen.getByRole('link', { name: 'Request a new link' })).toBeInTheDocument()
    // The link may still be good, for example after reloading the page.
    expect(screen.getByRole('heading', { name: 'Open the link in your email' })).toBeInTheDocument()
    expect(screen.queryByLabelText('New password')).not.toBeInTheDocument()
  })

  it('shows what is wrong with the password under its field', async () => {
    const api = backend(() => failure(400, 'VALIDATION_ERROR', { newPassword: 'Too common' }))
    const user = open('/reset-password#token=secret')
    await choose(user, 'short')
    const input = screen.getByLabelText('New password')
    expect(input).toHaveAccessibleDescription(/8 to 72 characters/)
    expect(input).toHaveFocus()
    expect(api.calls).toEqual([])
    await choose(user, '-but-longer')
    await waitFor(() => expect(input).toHaveAccessibleDescription('Too common'))
  })
})
