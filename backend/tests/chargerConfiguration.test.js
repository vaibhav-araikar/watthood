import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import Charger from "../src/models/charger.model.js";

import { chargerConfigurationSchema } from "../src/validators/chargerConfiguration.validator.js";

import {
  createChargerSchema,
  updateChargerSchema,
} from "../src/validators/charger.validator.js";

// Generate valid charger operational configuration
const configuration = {
  equipment: {
    manufacturer: "Test Manufacturer",
    model: "Test AC Charger",
  },

  metering: {
    type: "integrated",
  },

  safety: {
    acceptsElectricalSafetyRequirements: true,
    confirmsEquipmentCondition: true,
    agreesToProvideEvidence: true,
  },

  timeZone: "Asia/Kolkata",

  operatingHours: [
    {
      day: 1,
      opensAt: "08:00",
      closesAt: "12:00",
    },
    {
      day: 1,
      opensAt: "14:00",
      closesAt: "20:00",
    },
  ],
};

// Generate valid charger information
const validCharger = {
  name: "Home EV Charger",
  chargingType: "ac",
  connectorTypes: ["type2"],
  powerKW: 7.4,
  pricePerKWhPaise: 850,

  address: {
    addressLine1: "Development Test Address",
    city: "Nagpur",
    state: "Maharashtra",
    postalCode: "440001",
    country: "India",
  },
};

// Accept valid charger operational configuration
test("Accept valid charger configuration", () => {
  assert.equal(
    chargerConfigurationSchema.safeParse(configuration).success,
    true,
  );
});

// Preserve backward compatibility with existing drafts
test("Accept chargers without operational configuration", () => {
  assert.equal(createChargerSchema.safeParse(validCharger).success, true);
});

// Support configuration creation and updates
test("Accept configuration in charger create and update", () => {
  assert.equal(
    createChargerSchema.safeParse({
      ...validCharger,
      configuration,
    }).success,
    true,
  );

  assert.equal(
    updateChargerSchema.safeParse({
      configuration,
    }).success,
    true,
  );
});

// Require valid equipment information
test("Reject invalid equipment information", () => {
  const result = chargerConfigurationSchema.safeParse({
    ...configuration,

    equipment: {
      manufacturer: "",
      model: "Test Charger",
    },
  });

  assert.equal(result.success, false);
});

// Require supported energy metering methods
test("Reject invalid metering type", () => {
  const result = chargerConfigurationSchema.safeParse({
    ...configuration,

    metering: {
      type: "invalid",
    },
  });

  assert.equal(result.success, false);
});

// Prevent unauthorized safety verification
test("Reject injected safety approval fields", () => {
  const result = chargerConfigurationSchema.safeParse({
    ...configuration,

    safety: {
      ...configuration.safety,
      verified: true,
      reviewedBy: "unauthorized",
    },
  });

  assert.equal(result.success, false);
});

// Restrict operating schedules to the supported time zone
test("Reject unsupported operating time zone", () => {
  const result = chargerConfigurationSchema.safeParse({
    ...configuration,
    timeZone: "America/New_York",
  });

  assert.equal(result.success, false);
});

// Reject invalid weekly operating slots
test("Reject invalid operating hours", () => {
  const invalidSlots = [
    { day: 0, opensAt: "08:00", closesAt: "20:00" },
    { day: 8, opensAt: "08:00", closesAt: "20:00" },
    { day: 1, opensAt: "25:00", closesAt: "26:00" },
    { day: 1, opensAt: "20:00", closesAt: "08:00" },
    { day: 1, opensAt: "08:00", closesAt: "08:00" },
    { day: 1, opensAt: "24:00", closesAt: "24:00" },
  ];

  for (const slot of invalidSlots) {
    assert.equal(
      chargerConfigurationSchema.safeParse({
        ...configuration,
        operatingHours: [slot],
      }).success,
      false,
    );
  }
});

// Prevent overlapping operating schedules
test("Reject overlapping operating hours", () => {
  const result = chargerConfigurationSchema.safeParse({
    ...configuration,

    operatingHours: [
      {
        day: 1,
        opensAt: "08:00",
        closesAt: "15:00",
      },
      {
        day: 1,
        opensAt: "12:00",
        closesAt: "20:00",
      },
    ],
  });

  assert.equal(result.success, false);
});

// Support adjacent slots and midnight closing
test("Accept adjacent operating hours", () => {
  const result = chargerConfigurationSchema.safeParse({
    ...configuration,

    operatingHours: [
      {
        day: 1,
        opensAt: "00:00",
        closesAt: "12:00",
      },
      {
        day: 1,
        opensAt: "12:00",
        closesAt: "24:00",
      },
    ],
  });

  assert.equal(result.success, true);
});

// Allow offline drafts without a completed schedule
test("Accept incomplete operational readiness in drafts", () => {
  const result = chargerConfigurationSchema.safeParse({
    ...configuration,

    metering: {
      type: "not_configured",
    },

    safety: {
      acceptsElectricalSafetyRequirements: false,
      confirmsEquipmentCondition: false,
      agreesToProvideEvidence: false,
    },

    operatingHours: [],
  });

  assert.equal(result.success, true);
});

// Verify model accepts valid charger configuration
test("Store valid charger configuration in model", async () => {
  const charger = new Charger({
    ...validCharger,
    hostId: new mongoose.Types.ObjectId(),
    configuration,
  });

  await charger.validate();

  assert.equal(charger.configuration.metering.type, "integrated");

  assert.equal(charger.configuration.operatingHours.length, 2);

  assert.equal(charger.status, "draft");
  assert.equal(charger.availabilityStatus, "offline");
});

// Reject overlapping schedules at the database model level
test("Reject invalid charger configuration in model", async () => {
  const charger = new Charger({
    ...validCharger,
    hostId: new mongoose.Types.ObjectId(),

    configuration: {
      ...configuration,

      operatingHours: [
        {
          day: 1,
          opensAt: "08:00",
          closesAt: "18:00",
        },
        {
          day: 1,
          opensAt: "10:00",
          closesAt: "20:00",
        },
      ],
    },
  });

  await assert.rejects(() => charger.validate(), /configuration/);
});
