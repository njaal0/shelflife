import { useEffect, useState } from 'react'
import * as booksApi from '../api/books'
import type { BookRatingSummary } from '../api/types'
import { Icon } from './Icon'

const STAR_LEVELS = [5, 4, 3, 2, 1]

export function RatingSummary({ googleBookId }: { googleBookId?: string | null }) {
  const [summary, setSummary] = useState<BookRatingSummary | null>(null)

  useEffect(() => {
    if (!googleBookId) return
    let cancelled = false
    booksApi
      .getRatingSummary(googleBookId)
      .then((result) => {
        if (!cancelled) setSummary(result)
      })
      .catch(() => {
        // Other readers' ratings are an extra; leave them out.
      })
    return () => {
      cancelled = true
    }
  }, [googleBookId])

  if (!googleBookId || !summary) return null

  if (summary.ratingCount === 0) {
    return <p className="muted rating-summary-empty">No ratings from other readers yet</p>
  }

  const maxCount = Math.max(...STAR_LEVELS.map((star) => summary.distribution[String(star)] ?? 0))

  return (
    <div className="rating-summary">
      <div className="rating-summary-header">
        <Icon name="star" size={15} fill="currentColor" />
        <strong>{summary.averageRating?.toFixed(1)}</strong>
        <span className="muted">
          ({summary.ratingCount} rating{summary.ratingCount === 1 ? '' : 's'})
        </span>
      </div>
      <div className="rating-bars">
        {STAR_LEVELS.map((star) => {
          const count = summary.distribution[String(star)] ?? 0
          const width = maxCount === 0 ? 0 : (count / maxCount) * 100
          return (
            <div className="rating-bar-row" key={star}>
              <span className="rating-bar-label">{star}★</span>
              <span className="rating-bar-track">
                <span className="rating-bar-fill" style={{ width: `${width}%` }} />
              </span>
              <span className="rating-bar-count">{count}</span>
            </div>
          )
        })}
      </div>
    </div>
  )
}
