import { useEffect, useRef, type FocusEvent } from 'react'

/**
 * Keeps the focus in a section when the button that had it goes away, which it does as `change`
 * changes. Returns the props for the section.
 */
export function useKeepFocus<T extends HTMLElement>(change: unknown) {
  const ref = useRef<T>(null)
  const hadFocus = useRef(false)

  useEffect(() => {
    if (hadFocus.current && document.activeElement === document.body) ref.current?.focus({ preventScroll: true })
  }, [change])

  return {
    ref,
    tabIndex: -1,
    onFocus: () => {
      hadFocus.current = true
    },
    onBlur: (e: FocusEvent<T>) => {
      if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) hadFocus.current = false
    },
  }
}
