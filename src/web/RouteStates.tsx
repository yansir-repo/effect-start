import { Loader2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";

export function RoutePending() {
  return (
    <main className="mx-auto max-w-3xl px-5 py-24">
      <div
        className="flex items-center justify-center gap-2 text-sm text-muted-foreground"
        data-testid="route-pending"
      >
        <Loader2Icon className="size-4 animate-spin" aria-hidden="true" /> Loading…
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
    <main className="mx-auto grid max-w-3xl justify-items-center gap-3 px-5 py-24 text-center">
      <p className="font-semibold">Something went wrong</p>
      <pre
        className="max-w-full font-mono text-sm whitespace-pre-wrap text-destructive"
        data-testid="route-error"
      >
        {message}
      </pre>
      {reset !== undefined && (
        <Button variant="outline" data-testid="route-retry" onClick={reset}>
          Try again
        </Button>
      )}
    </main>
  );
}
