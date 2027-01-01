import { useId, useState, type Ref } from 'react'

interface PasswordFieldProps {
  value: string
  onChange: (value: string) => void
  error: string | null
  ref?: Ref<HTMLInputElement>
  autoFocus?: boolean
}

/** A new password, which can be shown to check it. Validate it with newPasswordError. */
export function PasswordField({ value, onChange, error, ref, autoFocus }: PasswordFieldProps) {
  const [visible, setVisible] = useState(false)
  const id = useId()

  // No maxLength: it would cut off a pasted password without a word.
  return (
    <>
      <div className="password-field">
        <label>
          New password
          <input
            ref={ref}
            type={visible ? 'text' : 'password'}
            autoComplete="new-password"
            autoCapitalize="none"
            spellCheck={false}
            required
            minLength={8}
            autoFocus={autoFocus}
            aria-invalid={error !== null}
            aria-describedby={error ? `${id}-error` : `${id}-hint`}
            value={value}
            onChange={(e) => onChange(e.target.value)}
          />
        </label>
        <div className="password-field-foot">
          <span id={`${id}-hint`}>8 to 72 characters</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setVisible(!visible)}>
            {visible ? 'Hide password' : 'Show password'}
          </button>
        </div>
      </div>
      {error && (
        <p className="error" id={`${id}-error`} role="alert">
          {error}
        </p>
      )}
    </>
  )
}
