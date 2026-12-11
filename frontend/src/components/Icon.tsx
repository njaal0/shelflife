import type { SVGProps } from 'react'

export type IconName =
  | 'shelf'
  | 'search'
  | 'clock'
  | 'user'
  | 'logout'
  | 'star'
  | 'trash'
  | 'pencil'
  | 'plus'
  | 'book'
  | 'check'
  | 'calendar'
  | 'chevronLeft'
  | 'chevronRight'
  | 'sun'
  | 'moon'

const PATHS: Record<IconName, string> = {
  shelf: 'M4 19V5M9 19V5M14 19V5m3 0 3 1.2V19l-3-1',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14Zm9 2-4.6-4.6',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-13v5l3.5 2',
  user: 'M12 12.5a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 8c1-3.5 3.8-5.5 7-5.5s6 2 7 5.5',
  logout: 'M9 20H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h3M16 16l4-4-4-4M20 12H9',
  star: 'm12 3.5 2.4 5 5.4.6-4 3.9 1 5.5-4.8-2.7-4.8 2.7 1-5.5-4-3.9 5.4-.6z',
  trash: 'M4 7h16M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2m2 0-.8 12.1a2 2 0 0 1-2 1.9H9.8a2 2 0 0 1-2-1.9L7 7',
  pencil: 'M4 20h4L19.5 8.5a2 2 0 0 0 0-2.8l-.7-.7a2 2 0 0 0-2.8 0L4.5 16.5Z M14 7l3 3',
  plus: 'M12 5v14M5 12h14',
  book: 'M5 19.5V6a2 2 0 0 1 2-2h11.5v15.5H7a2 2 0 0 0-2 2Zm0 0a2 2 0 0 0 2 2h11.5',
  check: 'm5 13 4 4L19 7',
  calendar: 'M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1ZM4 9h16M8 2v4M16 2v4',
  chevronLeft: 'M15 18l-6-6 6-6',
  chevronRight: 'M9 18l6-6-6-6',
  sun: 'M12 12m-4,0a4,4 0 1,0 8,0a4,4 0 1,0 -8,0 M12 2v2M12 20v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M2 12h2M20 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4',
  moon: 'M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79Z',
}

export function Icon({
  name,
  size = 18,
  ...rest
}: { name: IconName; size?: number } & SVGProps<SVGSVGElement>) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...rest}
    >
      <path d={PATHS[name]} />
    </svg>
  )
}
