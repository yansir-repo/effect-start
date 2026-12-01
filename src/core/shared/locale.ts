import { DateTime } from "effect";

/** One place for locale/date formatting; swap this when real UI copy lands. */
export const LOCALE = "en";

/** Dates are stored as UTC ISO strings; format them in UTC, not the viewer's zone. */
export const formatDate = (iso: string, locale: string = LOCALE): string =>
  DateTime.formatIntl(
    DateTime.makeUnsafe(iso),
    new Intl.DateTimeFormat(locale, {
      dateStyle: "medium",
      timeZone: "UTC",
    }),
  );
