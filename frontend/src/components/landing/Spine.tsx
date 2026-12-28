import type { CSSProperties } from 'react'

const CLOTHS = ['moss', 'inkblue', 'oxblood', 'tobacco', 'aubergine', 'bottle'] as const

/** Title, surname, width, height and cloth, in px at full size. The same author keeps the same cloth. */
export type SpineData = [title: string, author: string, width: number, height: number, cloth: (typeof CLOTHS)[number]]

/** `far` runs from 0 beside the light to 1 where it has faded, and dims the lettering to match. */
export function Spine({ book, far = 0, selected = false }: { book: SpineData; far?: number; selected?: boolean }) {
  const [title, author, width, height, cloth] = book
  return (
    <div
      className={`landing-spine${width < 48 ? ' landing-spine-thin' : ''}${selected ? ' landing-spine-selected' : ''}`}
      style={{ '--w': width, '--h': height, '--far': far, '--cloth': `var(--cloth-${cloth})` } as CSSProperties}
    >
      <span className="landing-spine-title">{title}</span>
      <span className="landing-spine-author">{author}</span>
    </div>
  )
}
