import assert from "node:assert/strict";
import mongoose from "mongoose";

import { randomUUID } from "node:crypto";
import { once } from "node:events";

// Use a dedicated test database connection
const mongoUri = process.env.WATTHOOD_TEST_MONGO_URI;

assert.ok(mongoUri, "WATTHOOD_TEST_MONGO_URI is required");

assert.notEqual(
  process.env.NODE_ENV,
  "production",
  "Never run integration fixtures in production",
);

// Generate a unique temporary database name
const databaseName =
  "watthood_test_chg_" + randomUUID().replaceAll("-", "").slice(0, 16);

const origin = "http://localhost:5173";

process.env.NODE_ENV = "development";
process.env.CORS_ORIGINS = origin;

let server;
let baseUrl;
let isolatedConnection = false;
let passed = 0;

// Record successful integration checks
const pass = (message) => {
  passed++;

  console.log(`PASS: ${message}`);
};

// Make a real HTTP request to the isolated backend
const request = async (method, path, token, body, expected = 200) => {
  const headers = {
    Origin: origin,
  };

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers,

    ...(body !== undefined && {
      body: JSON.stringify(body),
    }),

    signal: AbortSignal.timeout(15000),
  });

  const data = await response.json();

  assert.equal(
    response.status,
    expected,
    `${method} ${path}: ${data.message ?? "Unexpected status"}`,
  );

  pass(`${method} ${path} (${expected})`);

  return data;
};

try {
  // Connect exclusively to the temporary database
  await mongoose.connect(mongoUri, {
    dbName: databaseName,
    autoIndex: false,
    autoCreate: false,
    serverSelectionTimeoutMS: 10000,
  });

  assert.equal(mongoose.connection.name, databaseName);

  isolatedConnection = true;

  pass("Connected to isolated charger test database");

  // Load application modules after environment configuration
  const { default: app } = await import("../src/app.js");

  const { default: User } = await import("../src/models/user.model.js");

  const { default: Host } = await import("../src/models/host.model.js");

  const { default: Charger } = await import("../src/models/charger.model.js");

  const { default: AuthSession } =
    await import("../src/models/authSession.model.js");

  const { createSession } = await import("../src/services/session.service.js");

  // Initialize database indexes
  await Host.createIndexes();
  await Charger.createIndexes();
  await AuthSession.createIndexes();

  const indexes = await Charger.collection.indexes();

  assert.ok(indexes.some((index) => index.key.location === "2dsphere"));

  pass("Real MongoDB geospatial index exists");

  const now = new Date();

  const address = {
    addressLine1: "Development Test Address",
    addressLine2: "",
    city: "Nagpur",
    state: "Maharashtra",
    postalCode: "440001",
    country: "India",
  };

  // Create synthetic users only inside the test database
  const seedUser = async (label, role, hostStatus = null) => {
    const user = {
      _id: new mongoose.Types.ObjectId(),
      name: `Charger Test User ${label}`,
      email: `charger-test-${label}@example.com`,
      role,
      accountStatus: "active",
      emailVerifiedAt: now,
      createdAt: now,
      updatedAt: now,
      __v: 0,
    };

    await User.collection.insertOne(user);

    let host = null;

    if (hostStatus) {
      host = await Host.create({
        userId: user._id,
        displayName: `Test Host ${label}`,
        propertyType: "independent_house",
        propertyAuthorization: "owner",
        address,

        declarations: {
          hasPropertyPermission: true,
          acceptsSafetyRequirements: true,
          confirmsInformationAccuracy: true,
        },

        status: hostStatus,
        submittedAt: now,

        reviewedAt: hostStatus === "approved" ? now : null,
      });
    }

    // Generate a real authentication session
    const session = await createSession(
      user,
      "WattHood Charger Integration Test",
    );

    assert.ok(session.data.accessToken);

    return {
      user,
      host,
      token: session.data.accessToken,
    };
  };

  const A = await seedUser("a", "verified_host", "approved");

  const B = await seedUser("b", "verified_host", "approved");

  const driver = await seedUser("driver", "driver");

  const pending = await seedUser("pending", "pending_host", "pending_review");

  const unapproved = await seedUser(
    "unapproved",
    "verified_host",
    "pending_review",
  );

  pass("Five isolated authentication fixtures created");

  // Start a temporary backend on an available local port
  server = app.listen(0, "127.0.0.1");

  await once(server, "listening");

  baseUrl = `http://127.0.0.1:${server.address().port}/api/v1`;

  const payload = {
    name: "Home EV Charger",
    description: "Development charging equipment",
    chargingType: "ac",
    connectorTypes: ["type2"],
    powerKW: 7.4,
    pricePerKWhPaise: 850,
    address,
    confirmsSafeAccess: true,
  };

  // Verify authentication and host permissions
  await request("GET", "/chargers", null, undefined, 401);

  await request("GET", "/chargers", driver.token, undefined, 403);

  await request("POST", "/chargers", driver.token, payload, 403);

  await request("GET", "/chargers", pending.token, undefined, 403);

  await request("POST", "/chargers", pending.token, payload, 403);

  await request("GET", "/chargers", unapproved.token, undefined, 403);

  // Verify new approved host has no chargers
  const initial = await request("GET", "/chargers", A.token);

  assert.equal(initial.data.chargers.length, 0);

  pass("Initial charger list is empty");

  // Prevent unauthorized field injection
  await request(
    "POST",
    "/chargers",
    A.token,
    {
      ...payload,
      status: "approved",
      locationVerified: true,
    },
    400,
  );

  // Register the first charger
  const created = await request("POST", "/chargers", A.token, payload, 201);

  const charger = created.data.charger;
  const chargerId = charger.id;

  assert.ok(chargerId);
  assert.equal(charger.status, "draft");
  assert.equal(charger.availabilityStatus, "offline");
  assert.equal(charger.locationVerified, false);
  assert.equal(charger.location, null);

  assert.equal(charger.acceptInstantBookings, false);
  assert.equal(charger.acceptScheduledBookings, false);

  pass("Charger created with safe initial defaults");

  // Verify persisted ownership
  const stored = await Charger.findById(chargerId).lean();

  assert.equal(stored.hostId.toString(), A.host._id.toString());

  assert.equal(stored.pricePerKWhPaise, 850);

  pass("Charger ownership and pricing persisted");

  // Register another charger under the same host
  const second = await request(
    "POST",
    "/chargers",
    A.token,
    {
      ...payload,
      name: "Second Home Charger",
    },
    201,
  );

  const secondId = second.data.charger.id;

  assert.notEqual(chargerId, secondId);

  const owned = await request("GET", "/chargers", A.token);

  assert.equal(owned.data.chargers.length, 2);

  pass("One host can register multiple chargers");

  // Verify independent host accounts
  const other = await request("GET", "/chargers", B.token);

  assert.equal(other.data.chargers.length, 0);

  pass("Host charger lists are isolated");

  await request("GET", `/chargers/${chargerId}`, B.token, undefined, 404);

  await request(
    "PATCH",
    `/chargers/${chargerId}`,
    B.token,
    { name: "Unauthorized Update" },
    404,
  );

  await request("DELETE", `/chargers/${chargerId}`, B.token, undefined, 404);

  // Validate charger identifier
  await request("GET", "/chargers/invalid-id", A.token, undefined, 400);

  // Retrieve own charger
  await request("GET", `/chargers/${chargerId}`, A.token);

  // Update charger details
  const updated = await request("PATCH", `/chargers/${chargerId}`, A.token, {
    name: "Updated Home EV Charger",
    powerKW: 11,
    pricePerKWhPaise: 1050,
  });

  assert.equal(updated.data.charger.name, "Updated Home EV Charger");

  assert.equal(updated.data.charger.powerKW, 11);
  assert.equal(updated.data.charger.pricePerKWhPaise, 1050);

  pass("Charger updates persisted correctly");

  // Prevent direct approval and availability changes
  await request(
    "PATCH",
    `/chargers/${chargerId}`,
    A.token,
    { status: "approved" },
    400,
  );

  await request(
    "PATCH",
    `/chargers/${chargerId}`,
    A.token,
    { availabilityStatus: "available" },
    400,
  );

  // Verify charger location confirmation
  const locationPayload = {
    longitude: 79.0882,
    latitude: 21.1458,
    expectedUpdatedAt: updated.data.charger.updatedAt,
  };

  // Prevent cross-account location confirmation
  await request(
    "POST",
    `/chargers/${chargerId}/confirm-location`,
    B.token,
    locationPayload,
    404,
  );

  // Prevent invalid coordinate confirmation
  await request(
    "POST",
    `/chargers/${chargerId}/confirm-location`,
    A.token,
    {
      ...locationPayload,
      latitude: 100,
    },
    400,
  );

  // Prevent direct location verification
  await request(
    "POST",
    `/chargers/${chargerId}/confirm-location`,
    A.token,
    {
      ...locationPayload,
      locationVerified: true,
    },
    400,
  );

  // Reject outdated charger information
  await request(
    "POST",
    `/chargers/${chargerId}/confirm-location`,
    A.token,
    {
      ...locationPayload,
      expectedUpdatedAt: "2000-01-01T00:00:00.000Z",
    },
    409,
  );

  // Confirm fixed charger location
  const confirmed = await request(
    "POST",
    `/chargers/${chargerId}/confirm-location`,
    A.token,
    locationPayload,
  );

  assert.deepEqual(
    confirmed.data.charger.location.coordinates,
    [79.0882, 21.1458],
  );

  assert.equal(
    confirmed.data.charger.locationSource,
    "host_pin",
  );

  assert.equal(
    confirmed.data.charger.locationVerified,
    false,
  );

  assert.ok(
    confirmed.data.charger.locationConfirmedAt,
  );

  assert.equal(
    confirmed.data.charger.availabilityStatus,
    "offline",
  );

  pass("Fixed charger location confirmed without granting verification");

  // Verify location confirmation persisted in MongoDB
  const confirmedRecord = await Charger.findById(
    chargerId,
  ).lean();

  assert.deepEqual(
    confirmedRecord.location.coordinates,
    [79.0882, 21.1458],
  );

  assert.equal(
    confirmedRecord.locationVerified,
    false,
  );

  pass("Fixed charger coordinates persisted correctly");

  // Seed location data exclusively for reset testing
  await Charger.updateOne(
    { _id: chargerId },
    {
      $set: {
        location: {
          type: "Point",
          coordinates: [79.0882, 21.1458],
        },

        locationSource: "test_fixture",
        locationConfirmedAt: now,
        locationVerified: true,
        locationVerifiedAt: now,
      },
    },
    { runValidators: true },
  );

  // Changing address must invalidate previous location
  const relocated = await request("PATCH", `/chargers/${chargerId}`, A.token, {
    address: {
      ...address,
      addressLine1: "Updated Development Address",
    },
  });

  assert.equal(relocated.data.charger.location, null);
  assert.equal(relocated.data.charger.locationVerified, false);
  assert.equal(relocated.data.charger.locationConfirmedAt, null);
  assert.equal(relocated.data.charger.locationVerifiedAt, null);

  pass("Address update resets previous location verification");

  // Verify charger operational configuration
  const configurationPayload = {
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
        closesAt: "20:00",
      },
    ],
  };

  // Prevent cross-account configuration changes
  await request(
    "PATCH",
    `/chargers/${chargerId}`,
    B.token,
    { configuration: configurationPayload },
    404,
  );

  // Reject overlapping operating schedules
  await request(
    "PATCH",
    `/chargers/${chargerId}`,
    A.token,
    {
      configuration: {
        ...configurationPayload,

        operatingHours: [
          {
            day: 1,
            opensAt: "08:00",
            closesAt: "16:00",
          },
          {
            day: 1,
            opensAt: "12:00",
            closesAt: "20:00",
          },
        ],
      },
    },
    400,
  );

  // Prevent unauthorized safety approval
  await request(
    "PATCH",
    `/chargers/${chargerId}`,
    A.token,
    {
      configuration: {
        ...configurationPayload,

        safety: {
          ...configurationPayload.safety,
          verified: true,
        },
      },
    },
    400,
  );

  // Save valid equipment and operating configuration
  const configured = await request(
    "PATCH",
    `/chargers/${chargerId}`,
    A.token,
    { configuration: configurationPayload },
  );

  assert.deepEqual(
    configured.data.charger.configuration,
    configurationPayload,
  );

  assert.equal(
    configured.data.charger.status,
    "draft",
  );

  assert.equal(
    configured.data.charger.availabilityStatus,
    "offline",
  );

  pass("Configuration saved without activating charger");

  // Verify saved configuration survives another API request
  const configuredDetails = await request(
    "GET",
    `/chargers/${chargerId}`,
    A.token,
  );

  const configuredRecord = await Charger.findById(
    chargerId,
  ).lean();

  assert.deepEqual(
    configuredDetails.data.charger.configuration,
    configurationPayload,
  );

  assert.deepEqual(
    configuredRecord.configuration,
    configurationPayload,
  );

  pass("Equipment, metering and operating hours persisted");

  // Verify private charger evidence operations
  const { default: sharp } = await import("sharp");

  const evidenceImage = await sharp({
    create: {
      width: 800,
      height: 600,
      channels: 3,
      background: "#38E88A",
    },
  })
    .jpeg()
    .toBuffer();

  const evidencePath =
    `/chargers/${chargerId}/evidence`;

  const evidenceRevision =
    configuredDetails.data.charger.updatedAt;

  // Send multipart or binary evidence requests
  const evidenceRequest = async (
    method,
    token,
    expected,
    revision,
    image,
  ) => {
    const headers = {
      Origin: origin,
      Authorization: `Bearer ${token}`,
    };

    if (revision) {
      headers["X-Charger-Updated-At"] = revision;
    }

    let body;

    if (image !== undefined) {
      body = new FormData();

      body.append(
        "image",
        new Blob([image], {
          type: "image/jpeg",
        }),
        "evidence.jpg",
      );
    }

    const response = await fetch(
      `${baseUrl}${evidencePath}/charger`,
      {
        method,
        headers,
        body,
        signal: AbortSignal.timeout(15000),
      },
    );

    assert.equal(response.status, expected);

    pass(
      `${method} ${evidencePath}/charger (${expected})`,
    );

    return response;
  };

  // Reject evidence upload by another host
  await evidenceRequest(
    "PUT", B.token, 404,
    evidenceRevision, evidenceImage,
  );

  // Reject corrupted evidence content
  await evidenceRequest(
    "PUT", A.token, 400,
    evidenceRevision, Buffer.from("invalid"),
  );

  // Reject outdated evidence upload requests
  await evidenceRequest(
    "PUT", A.token, 409,
    "2000-01-01T00:00:00.000Z", evidenceImage,
  );

  // Upload valid charger evidence
  await evidenceRequest(
    "PUT", A.token, 200,
    evidenceRevision, evidenceImage,
  );

  const evidenceList = await request(
    "GET", evidencePath, A.token,
  );

  const uploadedEvidence =
    evidenceList.data.evidence.find(
      (item) => item.type === "charger",
    );

  assert.equal(uploadedEvidence.uploaded, true);
  assert.ok(uploadedEvidence.uploadedAt);
  assert.equal(uploadedEvidence.image, undefined);

  pass("Evidence metadata returned without private image bytes");

  // Download the private processed photograph
  const downloadedEvidence = await evidenceRequest(
    "GET", A.token, 200,
  );

  assert.equal(
    downloadedEvidence.headers.get("content-type"),
    "image/webp",
  );

  assert.equal(
    downloadedEvidence.headers.get("cache-control"),
    "no-store",
  );

  const downloadedBuffer = Buffer.from(
    await downloadedEvidence.arrayBuffer(),
  );

  assert.equal(
    (await sharp(downloadedBuffer).metadata()).format,
    "webp",
  );

  // Reject unauthorized evidence downloads
  await evidenceRequest(
    "GET", B.token, 404,
  );

  // Verify regular charger responses exclude evidence
  const privateDetails = await request(
    "GET", `/chargers/${chargerId}`, A.token,
  );

  assert.equal(
    privateDetails.data.charger.verificationEvidence,
    undefined,
  );

  // Changing equipment invalidates previous evidence
  const equipmentChanged = await request(
    "PATCH", `/chargers/${chargerId}`, A.token,
    { powerKW: 7.4 },
  );

  const resetEvidence = await request(
    "GET", evidencePath, A.token,
  );

  assert.ok(
    resetEvidence.data.evidence.every(
      (item) => item.uploaded === false,
    ),
  );

  pass("Equipment update invalidates previous evidence");

  // Upload evidence for the updated equipment
  const uploadedAgain = await evidenceRequest(
    "PUT", A.token, 200,
    equipmentChanged.data.charger.updatedAt,
    evidenceImage,
  );

  const uploadedAgainData = await uploadedAgain.json();

  // Remove uploaded evidence
  await evidenceRequest(
    "DELETE", A.token, 200,
    uploadedAgainData.data.updatedAt,
  );

  await evidenceRequest(
    "GET", A.token, 404,
  );

  // Verify charger submission and availability lifecycle
  const lifecycleCreated = await request(
    "POST",
    "/chargers",
    B.token,
    {
      ...payload,
      name: "Lifecycle Test Charger",
      configuration: configurationPayload,
    },
    201,
  );

  let lifecycle = lifecycleCreated.data.charger;

  const lifecyclePath = `/chargers/${lifecycle.id}`;

  // Reject submission by another host
  await request(
    "POST",
    `${lifecyclePath}/submit`,
    A.token,
    { expectedUpdatedAt: lifecycle.updatedAt },
    404,
  );

  // Reject submission without location and evidence
  await request(
    "POST",
    `${lifecyclePath}/submit`,
    B.token,
    { expectedUpdatedAt: lifecycle.updatedAt },
    400,
  );

  // Prevent unauthorized approval through submission
  await request(
    "POST",
    `${lifecyclePath}/submit`,
    B.token,
    {
      expectedUpdatedAt: lifecycle.updatedAt,
      status: "approved",
    },
    400,
  );

  // Confirm the installed charger location
  const lifecycleLocation = await request(
    "POST",
    `${lifecyclePath}/confirm-location`,
    B.token,
    {
      longitude: 79.0882,
      latitude: 21.1458,
      expectedUpdatedAt: lifecycle.updatedAt,
    },
  );

  lifecycle = lifecycleLocation.data.charger;

  // Upload all required verification evidence
  for (const type of [
    "charger",
    "connector",
    "meter",
    "installation",
    "safety_document",
  ]) {
    const form = new FormData();

    form.append(
      "image",
      new Blob([evidenceImage], {
        type: "image/jpeg",
      }),
      "evidence.jpg",
    );

    const response = await fetch(
      `${baseUrl}${lifecyclePath}/evidence/${type}`,
      {
        method: "PUT",

        headers: {
          Origin: origin,
          Authorization: `Bearer ${B.token}`,

          "X-Charger-Updated-At":
            lifecycle.updatedAt,
        },

        body: form,

        signal: AbortSignal.timeout(15000),
      },
    );

    const data = await response.json();

    assert.equal(
      response.status,
      200,
      data.message,
    );

    lifecycle.updatedAt = data.data.updatedAt;

    pass(`Uploaded required ${type} evidence`);
  }

  // Reject an outdated charger submission request
  await request(
    "POST",
    `${lifecyclePath}/submit`,
    B.token,
    {
      expectedUpdatedAt: "2000-01-01T00:00:00.000Z",
    },
    409,
  );

  // Submit the complete charger application
  const lifecycleSubmitted = await request(
    "POST",
    `${lifecyclePath}/submit`,
    B.token,
    {
      expectedUpdatedAt: lifecycle.updatedAt,
    },
  );

  lifecycle = lifecycleSubmitted.data.charger;

  assert.equal(lifecycle.status, "pending_review");
  assert.equal(lifecycle.locationVerified, false);
  assert.equal(lifecycle.availabilityStatus, "offline");
  assert.equal(lifecycle.acceptInstantBookings, false);
  assert.equal(lifecycle.acceptScheduledBookings, false);

  pass("Charger submitted without granting approval or availability");

  // Prevent duplicate submission
  await request(
    "POST",
    `${lifecyclePath}/submit`,
    B.token,
    {
      expectedUpdatedAt: lifecycle.updatedAt,
    },
    409,
  );

  // Prevent pending chargers from becoming available
  await request(
    "PATCH",
    `${lifecyclePath}/availability`,
    B.token,
    {
      availabilityStatus: "available",
      expectedUpdatedAt: lifecycle.updatedAt,
    },
    409,
  );

  // Prevent editing after actual submission
  await request(
    "PATCH",
    lifecyclePath,
    B.token,
    {
      name: "Unauthorized Edit",
    },
    409,
  );

  // Seed an approval fixture only in the isolated test database
  let lifecycleFixture = await Charger.findByIdAndUpdate(
    lifecycle.id,
    {
      $set: {
        status: "approved",
        reviewedAt: new Date(),
      },
    },
    {
      returnDocument: "after",
    },
  ).lean();

  // Approval without location verification cannot enable availability
  await request(
    "PATCH",
    `${lifecyclePath}/availability`,
    B.token,
    {
      availabilityStatus: "available",

      expectedUpdatedAt:
        lifecycleFixture.updatedAt.toISOString(),
    },
    409,
  );

  // Seed independent location verification for integration testing
  lifecycleFixture = await Charger.findByIdAndUpdate(
    lifecycle.id,
    {
      $set: {
        locationVerified: true,
        locationVerifiedAt: new Date(),
      },
    },
    {
      returnDocument: "after",
    },
  ).lean();

  // Enable approved charger availability
  const lifecycleAvailable = await request(
    "PATCH",
    `${lifecyclePath}/availability`,
    B.token,
    {
      availabilityStatus: "available",

      expectedUpdatedAt:
        lifecycleFixture.updatedAt.toISOString(),
    },
  );

  lifecycle = lifecycleAvailable.data.charger;

  assert.equal(lifecycle.availabilityStatus, "available");
  assert.equal(lifecycle.acceptInstantBookings, false);
  assert.equal(lifecycle.acceptScheduledBookings, false);

  pass("Only approved and verified charger can enable availability");

  // Enable maintenance mode
  const lifecycleMaintenance = await request(
    "PATCH",
    `${lifecyclePath}/availability`,
    B.token,
    {
      availabilityStatus: "maintenance",
      expectedUpdatedAt: lifecycle.updatedAt,
    },
  );

  lifecycle = lifecycleMaintenance.data.charger;

  assert.equal(
    lifecycle.availabilityStatus,
    "maintenance",
  );

  // Take the charger offline
  const lifecycleOffline = await request(
    "PATCH",
    `${lifecyclePath}/availability`,
    B.token,
    {
      availabilityStatus: "offline",
      expectedUpdatedAt: lifecycle.updatedAt,
    },
  );

  lifecycle = lifecycleOffline.data.charger;

  assert.equal(lifecycle.availabilityStatus, "offline");

  // Seed an occupied charger state for session protection testing
  lifecycleFixture = await Charger.findByIdAndUpdate(
    lifecycle.id,
    {
      $set: {
        availabilityStatus: "occupied",
      },
    },
    {
      returnDocument: "after",
    },
  ).lean();

  // Prevent interruption of occupied charging equipment
  await request(
    "PATCH",
    `${lifecyclePath}/availability`,
    B.token,
    {
      availabilityStatus: "offline",

      expectedUpdatedAt:
        lifecycleFixture.updatedAt.toISOString(),
    },
    409,
  );

  // Seed a submitted state for edit protection testing
  await Charger.updateOne(
    { _id: secondId },
    {
      $set: {
        status: "pending_review",
        submittedAt: now,
      },
    },
  );

  await request(
    "PATCH",
    `/chargers/${secondId}`,
    A.token,
    { name: "Forbidden Update" },
    409,
  );

  await request("DELETE", `/chargers/${secondId}`, A.token, undefined, 409);

  // Archive the editable draft
  await request("DELETE", `/chargers/${chargerId}`, A.token);

  await request("GET", `/chargers/${chargerId}`, A.token, undefined, 404);

  const archived = await Charger.findById(chargerId).lean();

  assert.ok(archived.archivedAt instanceof Date);
  assert.equal(archived.availabilityStatus, "offline");

  pass("Charger archived without permanent deletion");

  const remaining = await request("GET", "/chargers", A.token);

  assert.equal(remaining.data.chargers.length, 1);
  assert.equal(remaining.data.chargers[0].id, secondId);

  pass("Archived chargers excluded from active list");

  console.log(`\nALL ${passed} CHARGER API CHECKS PASSED`);
} finally {
  try {
    // Stop the temporary HTTP server
    if (server?.listening) {
      await new Promise((resolve, reject) => {
        server.close((error) => {
          if (error) {
            reject(error);
          } else {
            resolve();
          }
        });
      });
    }
  } finally {
    try {
      // Remove only the uniquely generated test database
      if (
        isolatedConnection &&
        mongoose.connection.readyState === 1 &&
        mongoose.connection.name === databaseName &&
        databaseName.startsWith("watthood_test_chg_")
      ) {
        await mongoose.connection.dropDatabase();

        console.log("PASS: Temporary test database removed");
      }
    } finally {
      await mongoose.disconnect();
    }
  }
}
