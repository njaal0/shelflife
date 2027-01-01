import { afterEach } from 'vitest'

afterEach(() => {
  Reflect.deleteProperty(navigator, 'locks')
})

/** A stand-in for navigator.locks, which jsdom lacks: exclusive, first come first served, not re-entrant. */
export function installLocks(): void {
  const last = new Map<string, Promise<unknown>>()
  const request = (name: string, run: () => Promise<unknown>) => {
    const result = (last.get(name) ?? Promise.resolve()).then(run)
    last.set(name, result.catch(() => {}))
    return result
  }
  Object.defineProperty(navigator, 'locks', { configurable: true, value: { request } })
}
