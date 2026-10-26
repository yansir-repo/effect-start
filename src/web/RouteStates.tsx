import { Loader2Icon } from "lucide-react";
import { css } from "styled-system/css";
import { Button } from "@/components/ui/button";

/** A centered status page: pending, error, not found. */
export const statusPage = css({
  mx: "auto",
  display: "grid",
  justifyItems: "center",
  gap: "3",
  maxWidth: "3xl",
  px: "5",
  py: "24",
  textAlign: "center",
});

export function RoutePending() {
  return (
    <main className={statusPage}>
      <div
        className={css({
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          gap: "2",
          fontSize: "sm",
          color: "muted.foreground",
        })}
        data-testid="route-pending"
      >
        <Loader2Icon
          className={css({ width: "4", height: "4", animation: "spin" })}
          aria-hidden="true"
        />{" "}
        Loading…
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
    <main className={statusPage}>
      <p className={css({ fontWeight: "semibold" })}>Something went wrong</p>
      <pre
        className={css({
          maxWidth: "full",
          fontFamily: "mono",
          fontSize: "sm",
          whiteSpace: "pre-wrap",
          color: "destructive",
        })}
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
