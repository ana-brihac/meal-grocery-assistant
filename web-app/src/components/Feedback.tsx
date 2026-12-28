import './feedback.css'

/** Inline "still loading" text. Deliberately plain — no spinner to animate. */
export function LoadingState({ label = 'Loading…' }: { label?: string }) {
  return (
    <p className="feedback" role="status">
      {label}
    </p>
  )
}

/**
 * A failed request. `message` comes straight from ApiError, which already
 * prefers the server's ProblemDetail `detail` — so it is fit to show as-is.
 */
export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="banner banner-danger" role="alert">
      <span style={{ flex: 1 }}>{message}</span>
      {onRetry && (
        <button type="button" className="btn btn-danger" onClick={onRetry}>
          Try again
        </button>
      )}
    </div>
  )
}

/** Nothing to show, with the action that would change that. */
export function EmptyState({
  title,
  body,
  action,
}: {
  title: string
  body?: string
  action?: React.ReactNode
}) {
  return (
    <div className="empty card">
      <h2 className="empty-title">{title}</h2>
      {body && <p className="empty-body">{body}</p>}
      {action}
    </div>
  )
}

/**
 * A confirmation for an action that destroys something. Rendered inline rather
 * than as a modal so it cannot be dismissed by a stray tap — the grocery-list
 * regenerate is the case this exists for, and losing a half-finished shop to a
 * mis-tap is exactly what it is guarding against.
 */
export function ConfirmInline({
  question,
  detail,
  confirmLabel,
  onConfirm,
  onCancel,
  busy = false,
}: {
  question: string
  detail?: string
  confirmLabel: string
  onConfirm: () => void
  onCancel: () => void
  busy?: boolean
}) {
  return (
    <div className="banner banner-warning confirm" role="alertdialog" aria-label={question}>
      <div className="confirm-text">
        <strong>{question}</strong>
        {detail && <span className="confirm-detail">{detail}</span>}
      </div>
      <div className="confirm-actions">
        <button type="button" className="btn" onClick={onCancel} disabled={busy}>
          Cancel
        </button>
        <button type="button" className="btn btn-danger" onClick={onConfirm} disabled={busy}>
          {busy ? 'Working…' : confirmLabel}
        </button>
      </div>
    </div>
  )
}
