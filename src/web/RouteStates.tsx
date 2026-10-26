export function RoutePending() {
  return (
    <main className="page">
      <div className="state" data-testid="route-pending">
        <span className="spinner" aria-hidden="true" /> Loading…
      </div>
    </main>
  );
}

export function RouteError({
  error,
  reset,
}: {
  readonly error: unknown;
  readonly reset?: () => void;
}) {
  const message = error instanceof Error ? error.message : String(error);
  return (
    <main className="page">
      <div className="state">
        <p className="state-title">Something went wrong</p>
        <pre className="route-error" data-testid="route-error">
          {message}
        </pre>
        {reset !== undefined && (
          <button type="button" className="button" data-testid="route-retry" onClick={reset}>
            Try again
          </button>
        )}
      </div>
    </main>
  );
}
