import { Icon } from './Icon'

interface StarRatingProps {
  value: number
  onChange?: (value: number) => void
  size?: number
}

export function StarRating({ value, onChange, size = 16 }: StarRatingProps) {
  const stars = [1, 2, 3, 4, 5]

  return (
    <span className={`star-rating${onChange ? ' star-rating-interactive' : ''}`}>
      {stars.map((star) => (
        <button
          key={star}
          type="button"
          className="star-button"
          disabled={!onChange}
          onClick={() => onChange?.(star === value ? 0 : star)}
          aria-label={`${star} star${star === 1 ? '' : 's'}`}
        >
          <Icon name="star" size={size} fill={star <= value ? 'currentColor' : 'none'} />
        </button>
      ))}
    </span>
  )
}
