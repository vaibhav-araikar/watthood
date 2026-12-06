import test from "node:test";

import assert from "node:assert/strict";

import { mkdtemp, rm, readdir } from "node:fs/promises";

import { tmpdir } from "node:os";

import path from "node:path";

import sharp from "sharp";

import {
  createProfileImageStorage,
  isValidProfileImageFilename,
} from "../src/services/profileImageStorage.service.js";

// Create isolated temporary storage for each test
const createTestStorage = async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), "watthood-profile-"));

  t.after(async () => {
    await rm(directory, {
      recursive: true,
      force: true,
    });
  });

  return {
    directory,
    storage: createProfileImageStorage(directory),
  };
};

// Generate sample WebP image
const createTestImage = async () => {
  return await sharp({
    create: {
      width: 512,
      height: 512,
      channels: 3,
      background: "#38E88A",
    },
  })
    .webp()
    .toBuffer();
};

// Save and retrieve an image
test("Save and retrieve profile image", async (t) => {
  const { storage } = await createTestStorage(t);

  const image = await createTestImage();

  const filename = await storage.save(image);

  assert.equal(isValidProfileImageFilename(filename), true);

  const savedImage = await storage.read(filename);

  assert.deepEqual(savedImage, image);
});

// Ensure every uploaded image gets a unique filename
test("Generate unique profile image filenames", async (t) => {
  const { storage } = await createTestStorage(t);

  const image = await createTestImage();

  const firstFilename = await storage.save(image);

  const secondFilename = await storage.save(image);

  assert.notEqual(firstFilename, secondFilename);
});

// Verify stored image removal
test("Remove stored profile image safely", async (t) => {
  const { directory, storage } = await createTestStorage(t);

  const image = await createTestImage();

  const filename = await storage.save(image);

  assert.equal(await storage.remove(filename), true);

  assert.equal(await storage.remove(filename), false);

  assert.deepEqual(await readdir(directory), []);
});

// Reject unauthorized file paths
test("Reject profile image path traversal", async (t) => {
  const { storage } = await createTestStorage(t);

  const invalidNames = [
    "../secret.webp",
    "../../.env",
    "..\\secret.webp",
    "C:\\secret.webp",
    "/secret.webp",
    "profile.jpg",
  ];

  for (const filename of invalidNames) {
    assert.equal(isValidProfileImageFilename(filename), false);

    await assert.rejects(
      storage.read(filename),
      /Invalid profile image filename/,
    );

    await assert.rejects(
      storage.remove(filename),
      /Invalid profile image filename/,
    );
  }
});

// Reject empty processed image
test("Reject empty processed profile image", async (t) => {
  const { storage } = await createTestStorage(t);

  await assert.rejects(
    storage.save(Buffer.alloc(0)),
    /Invalid processed profile image/,
  );
});
