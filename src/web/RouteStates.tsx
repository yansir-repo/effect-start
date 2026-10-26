export function RoutePending() {
  return (
    <main className="page">
      <p data-testid="route-pending">Loading…</p>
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
      <h1>Something went wrong</h1>
      <pre className="error" data-testid="route-error">
        {message}
      </pre>
      {reset !== undefined && (
        <button type="button" className="ghost" data-testid="route-retry" onClick={reset}>
          Try again
        </button>
      )}
    </main>
  );
}
