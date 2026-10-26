import { createFileRoute } from "@tanstack/react-router";

/**
 * Browser telemetry sink. This is intentionally a log boundary, not a database:
 * connect your APM/Sentry/OTel exporter here. The body is capped and never
 * echoed back.
 */
export const Route = createFileRoute("/api/telemetry")({
  server: {
    handlers: {
      POST: ({ request }) =>
        request.text().then((body) => {
          if (body.length <= 4_096) {
            console.log(`telemetry ${body}`);
          }
          return new Response(null, {
            status: 204,
            headers: { "cache-control": "no-store" },
          });
        }),
    },
  },
});
