import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import sharp from "sharp";

import Charger from "../src/models/charger.model.js";

import {
  EVIDENCE_TYPES,
  MAX_EVIDENCE_BYTES,
} from "../src/models/chargerEvidence.schema.js";

import {
  MAX_UPLOAD_BYTES,
  processChargerEvidence,
} from "../src/utils/chargerEvidenceImage.js";

// Generate valid charger information
const validCharger = {
  hostId: new mongoose.Types.ObjectId(),
  name: "Test EV Charger",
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

// Generate an isolated test photograph
const createTestImage = async () => {
  return sharp({
    create: {
      width: 1800,
      height: 900,
      channels: 3,
      background: "#38E88A",
    },
  })
    .withMetadata()
    .jpeg()
    .toBuffer();
};

// Process valid charger evidence
test("Process valid charger evidence image", async () => {
  const source = await createTestImage();

  const result = await processChargerEvidence(source, "image/jpeg");

  const metadata = await sharp(result.image).metadata();

  assert.equal(result.contentType, "image/webp");
  assert.equal(metadata.format, "webp");
  assert.equal(metadata.width, 1600);
  assert.equal(metadata.height, 800);

  assert.ok(result.image.length <= MAX_EVIDENCE_BYTES);

  assert.ok(result.uploadedAt instanceof Date);

  // Ensure private metadata is not retained
  assert.equal(metadata.exif, undefined);
});

// Reject corrupted or empty image content
test("Reject invalid charger evidence content", async () => {
  for (const image of [Buffer.alloc(0), Buffer.from("invalid image")]) {
    await assert.rejects(() => processChargerEvidence(image, "image/jpeg"), {
      code: "INVALID_EVIDENCE_IMAGE",
    });
  }
});

// Reject mismatched declared image types
test("Reject mismatched evidence image MIME type", async () => {
  const image = await createTestImage();

  await assert.rejects(() => processChargerEvidence(image, "image/png"), {
    code: "INVALID_EVIDENCE_IMAGE",
  });
});

// Reject unsupported evidence formats
test("Reject unsupported evidence image formats", async () => {
  const image = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>');

  await assert.rejects(() => processChargerEvidence(image, "image/svg+xml"), {
    code: "INVALID_EVIDENCE_IMAGE",
  });
});

// Reject oversized evidence uploads
test("Reject oversized charger evidence upload", async () => {
  await assert.rejects(
    () =>
      processChargerEvidence(Buffer.alloc(MAX_UPLOAD_BYTES + 1), "image/jpeg"),
    { code: "INVALID_EVIDENCE_IMAGE" },
  );
});

// Verify private evidence schema configuration
test("Define bounded private charger evidence", () => {
  const schemaPath = Charger.schema.path("verificationEvidence");

  assert.equal(schemaPath.options.select, false);

  assert.equal(EVIDENCE_TYPES.length, 5);

  assert.equal(new Charger(validCharger).verificationEvidence, undefined);
});

// Store processed evidence without activating charger
test("Store valid evidence in charger model", async () => {
  const image = await createTestImage();

  const photo = await processChargerEvidence(image, "image/jpeg");

  const charger = new Charger({
    ...validCharger,

    verificationEvidence: {
      charger: photo,
    },
  });

  await charger.validate();

  assert.equal(charger.verificationEvidence.charger.contentType, "image/webp");

  assert.equal(charger.status, "draft");
  assert.equal(charger.locationVerified, false);
  assert.equal(charger.availabilityStatus, "offline");
});

// Prevent oversized evidence at the model level
test("Reject oversized stored charger evidence", async () => {
  const charger = new Charger({
    ...validCharger,

    verificationEvidence: {
      charger: {
        image: Buffer.alloc(MAX_EVIDENCE_BYTES + 1),
        contentType: "image/webp",
        uploadedAt: new Date(),
      },
    },
  });

  await assert.rejects(() => charger.validate(), /verificationEvidence/);
});
