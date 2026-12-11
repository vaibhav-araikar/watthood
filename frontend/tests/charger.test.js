import test from "node:test";
import assert from "node:assert/strict";

import {
  createChargerForm,
  normalizeChargerForm,
  getChargerChanges,
  formatChargerPrice,
} from "../src/utils/charger.js";

// Generate a valid charger form
const validForm = () => ({
  ...createChargerForm(),

  name: "Home EV Charger",
  powerKW: "7.4",
  price: "8.50",
  connectorTypes: ["type2"],

  address: {
    addressLine1: "Test Address",
    addressLine2: "",
    city: "Nagpur",
    state: "Maharashtra",
    postalCode: "440001",
    country: "India",
  },
});

// Convert charging prices to integer paise
test("Normalize charger price and charging power", () => {
  const result = normalizeChargerForm(validForm());

  assert.equal(result.pricePerKWhPaise, 850);
  assert.equal(result.powerKW, 7.4);
});

// Support existing drafts without configuration
test("Keep charger configuration optional", () => {
  const result = normalizeChargerForm(validForm());

  assert.equal(result.configuration, undefined);
});

// Reject invalid monetary amounts
test("Reject invalid charger prices", () => {
  for (const price of ["0", "-1", "100.01", "1.001", ""]) {
    assert.throws(() =>
      normalizeChargerForm({
        ...validForm(),
        price,
      }),
    );
  }
});

// Avoid unnecessary location and evidence resets
test("Send only changed charger information", () => {
  const charger = normalizeChargerForm(validForm());

  const form = createChargerForm(charger);

  form.name = "Updated Charger";

  assert.deepEqual(getChargerChanges(form, charger), {
    name: "Updated Charger",
  });
});

// Skip unchanged charger updates
test("Skip unchanged charger fields", () => {
  const charger = normalizeChargerForm(validForm());

  assert.deepEqual(getChargerChanges(createChargerForm(charger), charger), {});
});

// Format integer paise for the interface
test("Display charging price correctly", () => {
  assert.equal(formatChargerPrice(850), "₹8.50/kWh");
});
