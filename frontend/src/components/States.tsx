export function Loading({ what }: { what: string }) {
  return (
    <div className="state" role="status" aria-live="polite">
      <div className="spinner" />
      <p className="muted">Loading {what}…</p>
    </div>
  )
}

export function ErrorState({
  message,
  onRetry,
}: {
  message: string
  onRetry?: () => void
}) {
  return (
    <div className="state" role="alert">
      <p className="state__title">That did not load</p>
      <p className="muted">{message}</p>
      {onRetry && (
        <button type="button" className="btn" onClick={onRetry}>
          Try again
        </button>
      )}
    </div>
  )
}

export function Empty({ title, hint }: { title: string; hint: string }) {
  return (
    <div className="state">
      <p className="state__title">{title}</p>
      <p className="muted">{hint}</p>
    </div>
  )
}
