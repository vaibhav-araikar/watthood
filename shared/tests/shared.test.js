import { test } from "node:test";
import assert from "node:assert/strict";
import { colors, radii, HEALTH_ROUTE, BOOKING_STATUS, isHealthResponse, formatMoney } from "../index.js";

const healthy = {
    success: true,
    message: "WattHood backend is running",
    database: "connected",
    timestamp: "2026-12-03T08:42:41.880Z"
};

test("approved design tokens", () => {
    assert.equal(colors.primary, "#38E88A");
    assert.equal(colors.background, "#080D0B");
    assert.equal(radii.card, 16);
    assert.equal(radii.control, 10);
    assert.equal(Object.keys(colors).length, 12);
});

test("health route is unchanged", () => {
    assert.equal(HEALTH_ROUTE, "/api/v1/health");
});

test("health response accepts valid data", () => {
    assert.equal(isHealthResponse(healthy), true);
    assert.equal(isHealthResponse({ ...healthy, success: false, database: "disconnected" }), true);
});

test("health response rejects invalid data", () => {
    assert.equal(isHealthResponse(null), false);
    assert.equal(isHealthResponse({ ...healthy, database: "disconnected" }), false);
    assert.equal(isHealthResponse({ ...healthy, timestamp: "invalid" }), false);
});

test("booking states are unique", () => {
    assert.equal(new Set(Object.values(BOOKING_STATUS)).size, 8);
});

test("money formatting accepts integer paise only", () => {
    assert.equal(formatMoney(16500), "₹165.00");
    assert.throws(() => formatMoney(12.5), TypeError);
    assert.throws(() => formatMoney("16500"), TypeError);
});
