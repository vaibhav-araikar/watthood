import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import Host from "../src/models/host.model.js";
import User from "../src/models/user.model.js";

import {
  getHostApplication,
  createHostApplication,
  updateHostApplication,
  submitHostApplication,
} from "../src/services/host.service.js";

const USER_ID = "507f1f77bcf86cd799439011";
const HOST_ID = "507f1f77bcf86cd799439012";

// Generate valid host application information
const validHost = {
  displayName: "Test Host",
  propertyType: "independent_house",
  propertyAuthorization: "owner",

  address: {
    addressLine1: "Test Address",
    addressLine2: "",
    city: "Nagpur",
    state: "Maharashtra",
    postalCode: "440001",
    country: "India",
  },

  declarations: {
    hasPropertyPermission: true,
    acceptsSafetyRequirements: true,
    confirmsInformationAccuracy: true,
  },
};

// Generate a sample host application
const sampleHost = (overrides = {}) => ({
  _id: HOST_ID,
  userId: USER_ID,
  ...validHost,
  status: "draft",
  reviewedBy: null,
  ...overrides,
});

// Create a chainable mocked database query
const mockQuery = (result) => ({
  session() {
    return this;
  },

  async lean() {
    return result;
  },
});

// Mock transaction execution for service unit testing
const mockTransaction = (t) => {
  const session = {};

  t.mock.method(mongoose.connection, "transaction", async (callback) =>
    callback(session),
  );

  return session;
};

// Retrieve only authenticated user's application
test("Retrieve owned host application", async (t) => {
  const database = t.mock.method(Host, "findOne", () =>
    mockQuery(sampleHost()),
  );

  const result = await getHostApplication(USER_ID);

  assert.deepEqual(database.mock.calls[0].arguments[0], { userId: USER_ID });

  assert.equal(result.id, HOST_ID);
  assert.equal(result.userId, undefined);
  assert.equal(result.reviewedBy, undefined);
});

// Handle accounts without host applications
test("Return null for missing host application", async (t) => {
  t.mock.method(Host, "findOne", () => mockQuery(null));

  assert.equal(await getHostApplication(USER_ID), null);
});

// Prevent client-controlled application status
test("Create host application with draft status", async (t) => {
  const database = t.mock.method(Host, "create", async (data) =>
    sampleHost(data),
  );

  const result = await createHostApplication(USER_ID, {
    ...validHost,
    status: "approved",
    reviewedBy: "unauthorized",
    userId: "unauthorized",
  });

  const data = database.mock.calls[0].arguments[0];

  assert.equal(data.userId, USER_ID);
  assert.equal(data.reviewedBy, undefined);
  assert.equal(result.status, "draft");
});

// Prevent duplicate host applications
test("Reject duplicate host application", async (t) => {
  t.mock.method(Host, "create", async () => {
    throw Object.assign(new Error("Duplicate host"), {
      code: 11000,
      keyPattern: {
        userId: 1,
      },
    });
  });

  await assert.rejects(
    () => createHostApplication(USER_ID, validHost),

    {
      code: "HOST_ALREADY_EXISTS",
    },
  );
});

// Restrict updates to editable draft fields
test("Update only owned draft applications", async (t) => {
  const database = t.mock.method(Host, "findOneAndUpdate", () =>
    mockQuery(
      sampleHost({
        displayName: "Updated Host",
      }),
    ),
  );

  await updateHostApplication(USER_ID, {
    displayName: "Updated Host",
    status: "approved",
  });

  const [filter, update, options] = database.mock.calls[0].arguments;

  assert.deepEqual(filter, {
    userId: USER_ID,
    status: "draft",
  });

  assert.deepEqual(update.$set, {
    displayName: "Updated Host",
  });

  assert.equal(options.runValidators, true);
});

// Prevent modifications after submission
test("Reject updates to submitted host applications", async (t) => {
  t.mock.method(Host, "findOneAndUpdate", () => mockQuery(null));

  t.mock.method(Host, "exists", async () => ({ _id: HOST_ID }));

  await assert.rejects(
    () =>
      updateHostApplication(USER_ID, {
        displayName: "Updated Host",
      }),

    {
      code: "HOST_NOT_EDITABLE",
    },
  );
});

// Require all declarations before changing account role
test("Reject incomplete host submission", async (t) => {
  mockTransaction(t);

  t.mock.method(Host, "findOne", () =>
    mockQuery(
      sampleHost({
        declarations: {
          ...validHost.declarations,
          hasPropertyPermission: false,
        },
      }),
    ),
  );

  const userUpdate = t.mock.method(User, "updateOne", async () =>
    assert.fail("Role must not change"),
  );

  await assert.rejects(
    () => submitHostApplication(USER_ID),

    {
      code: "INVALID_HOST_APPLICATION",
    },
  );

  assert.equal(userUpdate.mock.callCount(), 0);
});

// Prevent application submission from ineligible accounts
test("Reject ineligible host role transition", async (t) => {
  mockTransaction(t);

  t.mock.method(Host, "findOne", () => mockQuery(sampleHost()));

  t.mock.method(User, "updateOne", async () => ({ matchedCount: 0 }));

  const hostUpdate = t.mock.method(Host, "findOneAndUpdate", () =>
    assert.fail("Host must not be submitted"),
  );

  await assert.rejects(
    () => submitHostApplication(USER_ID),

    {
      code: "HOST_ROLE_CONFLICT",
    },
  );

  assert.equal(hostUpdate.mock.callCount(), 0);
});

// Verify successful transactional role transition
test("Submit application and select pending host role", async (t) => {
  const session = mockTransaction(t);

  t.mock.method(Host, "findOne", () => mockQuery(sampleHost()));

  const userUpdate = t.mock.method(User, "updateOne", async () => ({
    matchedCount: 1,
  }));

  const hostUpdate = t.mock.method(Host, "findOneAndUpdate", () =>
    mockQuery(
      sampleHost({
        status: "pending_review",
        submittedAt: new Date(),
      }),
    ),
  );

  const result = await submitHostApplication(USER_ID);

  const [filter, update, options] = userUpdate.mock.calls[0].arguments;

  assert.equal(filter.role, "driver");
  assert.equal(filter.accountStatus, "active");
  assert.deepEqual(filter.emailVerifiedAt, { $ne: null });

  assert.equal(update.$set.role, "pending_host");
  assert.equal(options.session, session);

  assert.equal(hostUpdate.mock.calls[0].arguments[2].session, session);

  assert.equal(result.role, "pending_host");
  assert.equal(result.application.status, "pending_review");
});

// Prevent duplicate application submission
test("Reject already submitted host application", async (t) => {
  mockTransaction(t);

  t.mock.method(Host, "findOne", () =>
    mockQuery(
      sampleHost({
        status: "pending_review",
      }),
    ),
  );

  await assert.rejects(
    () => submitHostApplication(USER_ID),

    {
      code: "HOST_NOT_EDITABLE",
    },
  );
});
