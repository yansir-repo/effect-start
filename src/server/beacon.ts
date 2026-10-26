import { Option, Schema } from "effect";
import {
  BEACON_LIMIT_BYTES,
  beaconEvent,
  CLOSED,
  TELEMETRY_NAMESPACE,
  TelemetryBeacon,
} from "../shared/telemetry.ts";

const decode = Schema.decodeUnknownOption(TelemetryBeacon);

/** The route's answer; the route (`src/routes/api/telemetry.ts`) makes it a Response. */
export type BeaconStatus = 204 | 400 | 411 | 413;

/**
 * The browser telemetry sink (`POST /api/telemetry`): a log boundary, not a
 * database. The size is judged from `Content-Length` before the body is read
 * (`sendBeacon` always sends one; without it the request is refused, so no
 * body of unknown size is buffered). The body must decode as exactly one
 * `TelemetryEvent`, closed; anything else is 400 and is not logged. The
 * logged value is the decoded event, never the raw text.
 */
export const receiveBeacon = (request: Request): Promise<BeaconStatus> => {
  const declared = request.headers.get("content-length");
  if (declared === null) return Promise.resolve(411);
  const length = Number(declared);
  if (!Number.isInteger(length) || length < 0 || length > BEACON_LIMIT_BYTES) {
    return Promise.resolve(413);
  }
  return request.text().then((body) =>
    Option.match(decode(body, CLOSED), {
      onNone: (): BeaconStatus => 400,
      onSome: (event): BeaconStatus => {
        const { _tag, ...fields } = event;
        console.log({ event: beaconEvent(event), [TELEMETRY_NAMESPACE]: fields });
        return 204;
      },
    }),
  );
};
