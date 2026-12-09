import test from "node:test";

import assert from "node:assert/strict";

import queryClient, {
  createQueryClient,
} from "../src/config/queryClient.js";

// Verify independent query client instances
test("Create independent query clients", () => {
  const accountA = createQueryClient();
  const accountB = createQueryClient();

  try {
    assert.notEqual(accountA, accountB);
    assert.notEqual(accountA, queryClient);
    assert.notEqual(accountB, queryClient);
  } finally {
    accountA.clear();
    accountB.clear();
  }
});

// Verify private account data does not cross query caches
test("Keep authenticated account query data isolated", () => {
  const accountA = createQueryClient();
  const accountB = createQueryClient();

  try {
    const queryKey = ["profile"];

    accountA.setQueryData(queryKey, {
      name: "Account A",
    });

    assert.equal(
      accountB.getQueryData(queryKey),
      undefined,
    );

    accountB.setQueryData(queryKey, {
      name: "Account B",
    });

    assert.deepEqual(
      accountA.getQueryData(queryKey),
      { name: "Account A" },
    );

    assert.deepEqual(
      accountB.getQueryData(queryKey),
      { name: "Account B" },
    );
  } finally {
    accountA.clear();
    accountB.clear();
  }
});

// Verify private cache cleanup does not affect another cache
test("Clear private cache without affecting public cache", () => {
  const privateClient = createQueryClient();
  const publicClient = createQueryClient();

  try {
    privateClient.setQueryData(
      ["profile"],
      { name: "Account A" },
    );

    publicClient.setQueryData(
      ["health"],
      { connected: true },
    );

    privateClient.clear();

    assert.equal(
      privateClient.getQueryData(["profile"]),
      undefined,
    );

    assert.deepEqual(
      publicClient.getQueryData(["health"]),
      { connected: true },
    );
  } finally {
    privateClient.clear();
    publicClient.clear();
  }
});

// Verify pending private query cancellation
test("Cancel pending queries when clearing private cache", async () => {
  const privateClient = createQueryClient();

  let requestAborted = false;

  try {
    const pendingRequest = privateClient.fetchQuery({
      queryKey: ["private-data"],

      queryFn: ({ signal }) => {
        return new Promise((resolve, reject) => {
          signal.addEventListener(
            "abort",
            () => {
              requestAborted = true;

              reject(new Error("Request aborted"));
            },
            { once: true },
          );
        });
      },
    });

    const rejection = assert.rejects(pendingRequest);

    privateClient.clear();

    await rejection;

    assert.equal(requestAborted, true);

    assert.equal(
      privateClient.getQueryData(["private-data"]),
      undefined,
    );

    assert.equal(
      privateClient.getQueryCache().getAll().length,
      0,
    );
  } finally {
    privateClient.clear();
  }
});
