import test from "node:test";

import assert from "node:assert/strict";

import {
  validateNotificationPreferences,
} from "../src/validators/notificationPreference.validator.js";

import {
  createDefaultNotificationPreferences,
} from "../src/utils/notificationPreferences.js";

// Verify complete notification preferences
test("Accept complete notification preferences", () => {
  const preferences =
    createDefaultNotificationPreferences();

  const result =
    validateNotificationPreferences(preferences);

  assert.equal(result.success, true);

  assert.deepEqual(
    result.data,
    preferences,
  );
});

// Verify partial preference updates
test("Accept partial notification preference updates", () => {
  const result = validateNotificationPreferences({
    channels: {
      email: false,
    },
  });

  assert.deepEqual(result, {
    success: true,

    data: {
      channels: {
        email: false,
      },
    },
  });
});

// Verify false values are preserved
test("Preserve false notification preference values", () => {
  const result = validateNotificationPreferences({
    channels: {
      inApp: false,
      email: false,
      push: false,
    },

    categories: {
      bookingUpdates: false,
      paymentUpdates: false,
    },
  });

  assert.equal(result.success, true);

  assert.equal(result.data.channels.inApp, false);

  assert.equal(result.data.channels.email, false);

  assert.equal(result.data.channels.push, false);

  assert.equal(
    result.data.categories.bookingUpdates,
    false,
  );

  assert.equal(
    result.data.categories.paymentUpdates,
    false,
  );
});

// Reject invalid request body types
test("Reject invalid notification preference request bodies", () => {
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
      validateNotificationPreferences(input);

    assert.equal(result.success, false);

    assert.ok(result.errors.length > 0);
  }
});

// Reject empty preference updates
test("Reject empty notification preference updates", () => {
  const result =
    validateNotificationPreferences({});

  assert.equal(result.success, false);
});

// Reject unknown preference groups
test("Reject unknown notification preference groups", () => {
  const result = validateNotificationPreferences({
    settings: {
      email: true,
    },
  });

  assert.equal(result.success, false);
});

// Prevent unauthorized field modification
test("Reject unauthorized notification preference fields", () => {
  const unauthorizedFields = [
    "userId",
    "_id",
    "__v",
    "role",
    "accountStatus",
    "securityAlerts",
    "createdAt",
    "updatedAt",
  ];

  for (const field of unauthorizedFields) {
    const result = validateNotificationPreferences({
      [field]: true,
    });

    assert.equal(result.success, false);
  }
});

// Reject invalid nested preference objects
test("Reject invalid notification preference group types", () => {
  const invalidValues = [
    null,
    undefined,
    [],
    "email",
    123,
    true,
  ];

  for (const value of invalidValues) {
    for (const group of ["channels", "categories"]) {
      const result =
        validateNotificationPreferences({
          [group]: value,
        });

      assert.equal(result.success, false);
    }
  }
});

// Reject empty preference groups
test("Reject empty notification preference groups", () => {
  const inputs = [
    {
      channels: {},
    },
    {
      categories: {},
    },
  ];

  for (const input of inputs) {
    const result =
      validateNotificationPreferences(input);

    assert.equal(result.success, false);
  }
});

// Reject unknown nested notification fields
test("Reject unknown nested notification preferences", () => {
  const inputs = [
    {
      channels: {
        sms: true,
      },
    },

    {
      categories: {
        securityAlerts: false,
      },
    },
  ];

  for (const input of inputs) {
    const result =
      validateNotificationPreferences(input);

    assert.equal(result.success, false);
  }
});

// Reject non-boolean notification preference values
test("Reject non-boolean notification preference values", () => {
  const invalidValues = [
    "true",
    "false",
    1,
    0,
    null,
    undefined,
    [],
    {},
  ];

  for (const value of invalidValues) {
    const channelResult =
      validateNotificationPreferences({
        channels: {
          email: value,
        },
      });

    const categoryResult =
      validateNotificationPreferences({
        categories: {
          bookingUpdates: value,
        },
      });

    assert.equal(
      channelResult.success,
      false,
    );

    assert.equal(
      categoryResult.success,
      false,
    );
  }
});

// Reject the entire update when one field is invalid
test("Reject mixed valid and invalid notification preferences", () => {
  const result = validateNotificationPreferences({
    channels: {
      email: false,
      push: "true",
    },
  });

  assert.equal(result.success, false);

  assert.equal(result.data, undefined);

  assert.ok(
    result.errors.includes(
      "channels.push must be a boolean",
    ),
  );
});

// Prevent prototype pollution through preference fields
test("Reject prototype pollution preference fields", () => {
  const inputs = [
    JSON.parse(
      '{"__proto__":{"polluted":true}}',
    ),

    JSON.parse(
      '{"channels":{"__proto__":{"polluted":true}}}',
    ),

    {
      channels: {
        constructor: true,
      },
    },

    {
      categories: {
        prototype: true,
      },
    },
  ];

  for (const input of inputs) {
    const result =
      validateNotificationPreferences(input);

    assert.equal(result.success, false);
  }

  assert.equal(
    Object.prototype.polluted,
    undefined,
  );
});

// Verify validation does not modify input objects
test("Preserve original notification preference input", () => {
  const input = {
    channels: {
      email: true,
    },

    categories: {
      productUpdates: false,
    },
  };

  const original = structuredClone(input);

  const result =
    validateNotificationPreferences(input);

  assert.equal(result.success, true);

  result.data.channels.email = false;

  result.data.categories.productUpdates = true;

  assert.deepEqual(input, original);
});

// Reject objects containing inherited preferences
test("Reject inherited notification preference objects", () => {
  const input = Object.create({
    channels: {
      email: true,
    },
  });

  const result =
    validateNotificationPreferences(input);

  assert.equal(result.success, false);
});
