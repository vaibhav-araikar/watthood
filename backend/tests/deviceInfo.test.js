import test from "node:test";
import assert from "node:assert/strict";

import { getDeviceInfo } from "../src/utils/deviceInfo.js";

// Identify Chrome running on Windows
test("Identify Windows Chrome desktop", () => {
  const result = getDeviceInfo(
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36",
  );

  assert.deepEqual(result, {
    browser: "Chrome",
    os: "Windows",
    deviceType: "desktop",
  });
});

// Distinguish Edge from Chrome
test("Identify Windows Edge desktop", () => {
  const result = getDeviceInfo(
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0",
  );

  assert.deepEqual(result, {
    browser: "Edge",
    os: "Windows",
    deviceType: "desktop",
  });
});

// Identify Android mobile browser
test("Identify Android Chrome mobile", () => {
  const result = getDeviceInfo(
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36",
  );

  assert.deepEqual(result, {
    browser: "Chrome",
    os: "Android",
    deviceType: "mobile",
  });
});

// Identify Android tablet browser
test("Identify Android Chrome tablet", () => {
  const result = getDeviceInfo(
    "Mozilla/5.0 (Linux; Android 14; Tablet) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36",
  );

  assert.deepEqual(result, {
    browser: "Chrome",
    os: "Android",
    deviceType: "tablet",
  });
});

// Identify Safari running on iPhone
test("Identify iPhone Safari mobile", () => {
  const result = getDeviceInfo(
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1",
  );

  assert.deepEqual(result, {
    browser: "Safari",
    os: "iOS",
    deviceType: "mobile",
  });
});

// Identify Safari running on iPad
test("Identify iPad Safari tablet", () => {
  const result = getDeviceInfo(
    "Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1",
  );

  assert.deepEqual(result, {
    browser: "Safari",
    os: "iPadOS",
    deviceType: "tablet",
  });
});

// Identify Safari running on macOS
test("Identify macOS Safari desktop", () => {
  const result = getDeviceInfo(
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15",
  );

  assert.deepEqual(result, {
    browser: "Safari",
    os: "macOS",
    deviceType: "desktop",
  });
});

// Identify Firefox running on Linux
test("Identify Linux Firefox desktop", () => {
  const result = getDeviceInfo(
    "Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0",
  );

  assert.deepEqual(result, {
    browser: "Firefox",
    os: "Linux",
    deviceType: "desktop",
  });
});

// Distinguish Chrome from Safari on iOS
test("Identify iOS Chrome mobile", () => {
  const result = getDeviceInfo(
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 CriOS/131.0.0.0 Mobile/15E148 Safari/604.1",
  );

  assert.deepEqual(result, {
    browser: "Chrome",
    os: "iOS",
    deviceType: "mobile",
  });
});

// Distinguish Opera from Chrome
test("Identify Windows Opera desktop", () => {
  const result = getDeviceInfo(
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36 OPR/115.0.0.0",
  );

  assert.deepEqual(result, {
    browser: "Opera",
    os: "Windows",
    deviceType: "desktop",
  });
});

// Safely handle missing or unrecognized User-Agent
test("Handle unknown and invalid User-Agent values", () => {
  const inputs = [
    null,
    undefined,
    "",
    "   ",
    123,
    {},
    "UnknownClient",
  ];

  for (const input of inputs) {
    assert.deepEqual(getDeviceInfo(input), {
      browser: "Unknown",
      os: "Unknown",
      deviceType: "unknown",
    });
  }
});
