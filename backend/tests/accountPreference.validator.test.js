import test from "node:test";

import assert from "node:assert/strict";

import {
  validateAccountPreferences,
} from "../src/validators/accountPreference.validator.js";

import {
  createDefaultAccountPreferences,
  SUPPORTED_REDUCED_MOTION,
  SUPPORTED_TIME_ZONES,
  SUPPORTED_DISTANCE_UNITS,
  SUPPORTED_SEARCH_RADIUS_KM,
} from "../src/utils/accountPreferences.js";

// Verify complete default account preferences
test("Accept complete default account preferences", () => {
  const preferences =
    createDefaultAccountPreferences();

  const result =
    validateAccountPreferences(preferences);

  assert.equal(result.success, true);

  assert.deepEqual(
    result.data,
    preferences,
  );
});

// Verify partial account preference updates
test("Accept partial account preference updates", () => {
  const result = validateAccountPreferences({
    charging: {
      searchRadiusKm: 20,
    },
  });

  assert.deepEqual(result, {
    success: true,

    data: {
      charging: {
        searchRadiusKm: 20,
      },
    },
  });
});

// Verify all supported reduced motion preferences
test("Accept supported reduced motion preferences", () => {
  for (const value of SUPPORTED_REDUCED_MOTION) {
    const result = validateAccountPreferences({
      appearance: {
        reducedMotion: value,
      },
    });

    assert.equal(result.success, true);

    assert.equal(
      result.data.appearance.reducedMotion,
      value,
    );
  }
});

// Verify all supported time zones
test("Accept supported account time zones", () => {
  for (const value of SUPPORTED_TIME_ZONES) {
    const result = validateAccountPreferences({
      regional: {
        timeZone: value,
      },
    });

    assert.equal(result.success, true);

    assert.equal(
      result.data.regional.timeZone,
      value,
    );
  }
});

// Verify all supported distance units
test("Accept supported distance display units", () => {
  for (const value of SUPPORTED_DISTANCE_UNITS) {
    const result = validateAccountPreferences({
      charging: {
        distanceUnit: value,
      },
    });

    assert.equal(result.success, true);

    assert.equal(
      result.data.charging.distanceUnit,
      value,
    );
  }
});

// Verify all supported charging search radius values
test("Accept supported charging search radius values", () => {
  for (const value of SUPPORTED_SEARCH_RADIUS_KM) {
    const result = validateAccountPreferences({
      charging: {
        searchRadiusKm: value,
      },
    });

    assert.equal(result.success, true);

    assert.equal(
      result.data.charging.searchRadiusKm,
      value,
    );
  }
});

// Reject invalid request body types
test("Reject invalid account preference request bodies", () => {
  const invalidInputs = [
    null,
    undefined,
    [],
    "preferences",
    123,
    true,
  ];

  for (const input of invalidInputs) {
    const result =
      validateAccountPreferences(input);

    assert.equal(result.success, false);

    assert.ok(result.errors.length > 0);
  }
});

// Reject empty account preference updates
test("Reject empty account preference updates", () => {
  const result =
    validateAccountPreferences({});

  assert.equal(result.success, false);
});

// Reject unauthorized preference groups
test("Reject unauthorized account preference groups", () => {
  const unauthorizedGroups = [
    "userId",
    "_id",
    "__v",
    "role",
    "accountStatus",
    "createdAt",
    "updatedAt",
    "notifications",
    "settings",
  ];

  for (const group of unauthorizedGroups) {
    const result = validateAccountPreferences({
      [group]: true,
    });

    assert.equal(result.success, false);
  }
});

// Reject invalid nested preference objects
test("Reject invalid account preference group types", () => {
  const invalidValues = [
    null,
    undefined,
    [],
    "invalid",
    123,
    true,
  ];

  for (const value of invalidValues) {
    for (const group of [
      "appearance",
      "regional",
      "charging",
    ]) {
      const result =
        validateAccountPreferences({
          [group]: value,
        });

      assert.equal(result.success, false);
    }
  }
});

// Reject empty nested preference groups
test("Reject empty account preference groups", () => {
  for (const group of [
    "appearance",
    "regional",
    "charging",
  ]) {
    const result = validateAccountPreferences({
      [group]: {},
    });

    assert.equal(result.success, false);
  }
});

// Reject unsupported and read-only preference fields
test("Reject unsupported account preference fields", () => {
  const invalidInputs = [
    {
      appearance: {
        theme: "light",
      },
    },

    {
      regional: {
        language: "hi",
      },
    },

    {
      regional: {
        currency: "USD",
      },
    },

    {
      charging: {
        maximumPrice: 100,
      },
    },
  ];

  for (const input of invalidInputs) {
    const result =
      validateAccountPreferences(input);

    assert.equal(result.success, false);
  }
});

// Reject unsupported reduced motion preferences
test("Reject invalid reduced motion preferences", () => {
  const invalidValues = [
    "always",
    "off",
    "SYSTEM",
    true,
    false,
    1,
    null,
    undefined,
    [],
    {},
  ];

  for (const value of invalidValues) {
    const result = validateAccountPreferences({
      appearance: {
        reducedMotion: value,
      },
    });

    assert.equal(result.success, false);
  }
});

// Reject unsupported time zones
test("Reject invalid account time zones", () => {
  const invalidValues = [
    "IST",
    "GMT",
    "Asia/Unknown",
    "asia/kolkata",
    "",
    123,
    true,
    null,
    undefined,
  ];

  for (const value of invalidValues) {
    const result = validateAccountPreferences({
      regional: {
        timeZone: value,
      },
    });

    assert.equal(result.success, false);
  }
});

// Reject unsupported distance units
test("Reject invalid distance display units", () => {
  const invalidValues = [
    "meters",
    "kilometers",
    "KM",
    "",
    1,
    true,
    null,
    undefined,
  ];

  for (const value of invalidValues) {
    const result = validateAccountPreferences({
      charging: {
        distanceUnit: value,
      },
    });

    assert.equal(result.success, false);
  }
});

// Reject unsupported numeric charging radius values
test("Reject invalid charging search radius values", () => {
  const invalidValues = [
    -10,
    0,
    1,
    15,
    20.5,
    100,
    1000,
    NaN,
    Infinity,
    -Infinity,
  ];

  for (const value of invalidValues) {
    const result = validateAccountPreferences({
      charging: {
        searchRadiusKm: value,
      },
    });

    assert.equal(result.success, false);
  }
});

// Prevent numeric string and boolean type conversion
test("Reject non-numeric charging search radius types", () => {
  const invalidValues = [
    "5",
    "10",
    "20",
    "30",
    "50",
    true,
    false,
    null,
    undefined,
    [20],
    {},
  ];

  for (const value of invalidValues) {
    const result = validateAccountPreferences({
      charging: {
        searchRadiusKm: value,
      },
    });

    assert.equal(result.success, false);
  }
});

// Reject complete updates containing invalid fields
test("Reject mixed valid and invalid account preferences", () => {
  const result = validateAccountPreferences({
    appearance: {
      reducedMotion: "reduce",
    },

    charging: {
      distanceUnit: "mi",

      searchRadiusKm: "20",
    },
  });

  assert.equal(result.success, false);

  assert.equal(result.data, undefined);

  assert.ok(
    result.errors.includes(
      "charging.searchRadiusKm must be one of: 5, 10, 20, 30, 50",
    ),
  );
});

// Prevent prototype pollution through account preferences
test("Reject prototype pollution account preference fields", () => {
  const invalidInputs = [
    JSON.parse(
      '{"__proto__":{"polluted":true}}',
    ),

    JSON.parse(
      '{"charging":{"__proto__":{"polluted":true}}}',
    ),

    {
      appearance: {
        constructor: "reduce",
      },
    },

    {
      regional: {
        prototype: "UTC",
      },
    },
  ];

  for (const input of invalidInputs) {
    const result =
      validateAccountPreferences(input);

    assert.equal(result.success, false);
  }

  assert.equal(
    Object.prototype.polluted,
    undefined,
  );
});

// Reject objects containing inherited preference groups
test("Reject inherited account preference objects", () => {
  const input = Object.create({
    charging: {
      searchRadiusKm: 20,
    },
  });

  const result =
    validateAccountPreferences(input);

  assert.equal(result.success, false);
});

// Verify validation does not modify original input objects
test("Preserve original account preference input", () => {
  const input = {
    appearance: {
      reducedMotion: "system",
    },

    regional: {
      timeZone: "Asia/Kolkata",
    },

    charging: {
      distanceUnit: "km",

      searchRadiusKm: 10,
    },
  };

  const original = structuredClone(input);

  const result =
    validateAccountPreferences(input);

  assert.equal(result.success, true);

  result.data.appearance.reducedMotion = "reduce";

  result.data.regional.timeZone = "UTC";

  result.data.charging.distanceUnit = "mi";

  result.data.charging.searchRadiusKm = 50;

  assert.deepEqual(input, original);
});
