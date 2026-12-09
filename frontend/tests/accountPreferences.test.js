import test from "node:test";

import assert from "node:assert/strict";

import {
  formatAccountDateTime,
  formatDistance,
} from "../src/utils/accountPreferences.js";

// Fixed timestamp for predictable time zone testing
const timestamp = "2026-12-09T04:30:00.000Z";

const timeOptions = {
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
};

// Time zone formatting tests

test("Format timestamp using Asia/Kolkata time zone", () => {
  const result = formatAccountDateTime(
    timestamp,
    "Asia/Kolkata",
    timeOptions,
  );

  assert.equal(result, "10:00");
});

test("Format timestamp using UTC time zone", () => {
  const result = formatAccountDateTime(
    timestamp,
    "UTC",
    timeOptions,
  );

  assert.equal(result, "04:30");
});

test("Use Asia/Kolkata as the default time zone", () => {
  const result = formatAccountDateTime(
    timestamp,
    undefined,
    timeOptions,
  );

  assert.equal(result, "10:00");
});

test("Fallback to Asia/Kolkata for unsupported time zone", () => {
  const result = formatAccountDateTime(
    timestamp,
    "Invalid/Timezone",
    timeOptions,
  );

  assert.equal(result, "10:00");
});

test("Handle date rollover between UTC and IST", () => {
  const lateTimestamp = "2026-12-09T22:30:00.000Z";

  const options = {
    day: "numeric",
  };

  const utcDate = formatAccountDateTime(
    lateTimestamp,
    "UTC",
    options,
  );

  const istDate = formatAccountDateTime(
    lateTimestamp,
    "Asia/Kolkata",
    options,
  );

  assert.equal(utcDate, "9");
  assert.equal(istDate, "10");
});

test("Support JavaScript Date objects", () => {
  const date = new Date(timestamp);

  const result = formatAccountDateTime(
    date,
    "UTC",
    timeOptions,
  );

  assert.equal(result, "04:30");
});

test("Do not modify the original Date object", () => {
  const date = new Date(timestamp);

  const originalTime = date.getTime();

  formatAccountDateTime(
    date,
    "Asia/Kolkata",
  );

  assert.equal(date.getTime(), originalTime);
});

test("Format date and time using default formatting options", () => {
  const expected = new Intl.DateTimeFormat(
    "en-IN",
    {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "UTC",
    },
  ).format(new Date(timestamp));

  assert.equal(
    formatAccountDateTime(timestamp, "UTC"),
    expected,
  );
});

test("Selected time zone overrides custom formatting time zone", () => {
  const result = formatAccountDateTime(
    timestamp,
    "UTC",
    {
      ...timeOptions,
      timeZone: "Asia/Kolkata",
    },
  );

  assert.equal(result, "04:30");
});

test("Handle null timestamp safely", () => {
  assert.equal(
    formatAccountDateTime(null),
    "—",
  );
});

test("Handle undefined timestamp safely", () => {
  assert.equal(
    formatAccountDateTime(undefined),
    "—",
  );
});

test("Handle empty timestamp safely", () => {
  assert.equal(
    formatAccountDateTime(""),
    "—",
  );
});

test("Handle invalid timestamp safely", () => {
  assert.equal(
    formatAccountDateTime("invalid-date"),
    "—",
  );
});

test("Handle invalid Date object safely", () => {
  assert.equal(
    formatAccountDateTime(new Date(NaN)),
    "—",
  );
});

// Distance formatting tests

test("Format distance in kilometres", () => {
  assert.equal(
    formatDistance(10, "km"),
    "10 km",
  );
});

test("Format distance in miles", () => {
  assert.equal(
    formatDistance(10, "mi"),
    "6.2 mi",
  );
});

test("Use kilometres as the default distance unit", () => {
  assert.equal(
    formatDistance(20),
    "20 km",
  );
});

test("Round kilometre distance to one decimal place", () => {
  assert.equal(
    formatDistance(10.456, "km"),
    "10.5 km",
  );
});

test("Format zero distance correctly", () => {
  assert.equal(
    formatDistance(0, "km"),
    "0 km",
  );

  assert.equal(
    formatDistance(0, "mi"),
    "0.0 mi",
  );
});

test("Reject negative distance", () => {
  assert.equal(
    formatDistance(-10),
    "—",
  );
});

test("Reject non-numeric distance", () => {
  assert.equal(
    formatDistance("10"),
    "—",
  );
});

test("Reject non-finite distance", () => {
  assert.equal(
    formatDistance(Infinity),
    "—",
  );

  assert.equal(
    formatDistance(NaN),
    "—",
  );
});

test("Reject missing distance", () => {
  assert.equal(
    formatDistance(null),
    "—",
  );

  assert.equal(
    formatDistance(undefined),
    "—",
  );
});

test("Fallback to kilometres for unsupported distance unit", () => {
  assert.equal(
    formatDistance(10, "invalid"),
    "10 km",
  );
});
