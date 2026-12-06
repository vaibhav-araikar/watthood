import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";

import express from "express";
import sharp from "sharp";

import { processProfileImage } from "../src/services/profileImage.service.js";

import { uploadProfileImage } from "../src/middleware/upload.middleware.js";

import { requireVerifiedAccount } from "../src/middleware/auth.middleware.js";

// Generate sample PNG image
const createTestImage = async () => {
  return await sharp({
    create: {
      width: 100,
      height: 100,
      channels: 3,
      background: "#38E88A",
    },
  })
    .png()
    .toBuffer();
};

// Create isolated HTTP test server
const startTestServer = async (t, verified = true) => {
  const app = express();

  app.post(
    "/upload",

    // Simulate authenticated account only inside tests
    (req, res, next) => {
      req.auth = {
        userId: "test-user",
        scope: verified ? "account" : "verification",
      };

      req.user = {
        emailVerifiedAt: verified ? new Date() : null,
      };

      next();
    },

    requireVerifiedAccount,

    uploadProfileImage,

    (req, res) => {
      return res.status(200).json({
        success: true,
        size: req.file.size,
      });
    },
  );

  const server = app.listen(0, "127.0.0.1");

  await once(server, "listening");

  t.after(async () => {
    await new Promise((resolve) => {
      server.close(resolve);
      server.closeAllConnections();
    });
  });

  return `http://127.0.0.1:${server.address().port}/upload`;
};

// Create multipart image data
const createImageForm = async (
  fieldName = "profileImage",
  mimeType = "image/png",
) => {
  const image = await createTestImage();

  const form = new FormData();

  form.append(fieldName, new Blob([image], { type: mimeType }), "test.png");

  return form;
};

// Accept valid multipart image
test("Accept valid multipart profile image", async (t) => {
  const url = await startTestServer(t);

  const response = await fetch(url, {
    method: "POST",
    body: await createImageForm(),
  });

  assert.equal(response.status, 200);

  const data = await response.json();

  assert.equal(data.success, true);
  assert.ok(data.size > 0);
});

// Reject incorrect upload field
test("Reject incorrect image field name", async (t) => {
  const url = await startTestServer(t);

  const response = await fetch(url, {
    method: "POST",
    body: await createImageForm("wrongField"),
  });

  assert.equal(response.status, 400);
});

// Reject multiple uploaded images
test("Reject multiple profile images", async (t) => {
  const url = await startTestServer(t);

  const form = await createImageForm();

  form.append(
    "profileImage",
    new Blob([await createTestImage()], { type: "image/png" }),
    "second.png",
  );

  const response = await fetch(url, {
    method: "POST",
    body: form,
  });

  assert.equal(response.status, 400);
});

// Reject unsupported MIME type
test("Reject unsupported image MIME type", async (t) => {
  const url = await startTestServer(t);

  const response = await fetch(url, {
    method: "POST",
    body: await createImageForm("profileImage", "application/octet-stream"),
  });

  assert.equal(response.status, 415);
});

// Reject additional multipart fields
test("Reject additional multipart fields", async (t) => {
  const url = await startTestServer(t);

  const form = await createImageForm();

  form.append("role", "verified_host");

  const response = await fetch(url, {
    method: "POST",
    body: form,
  });

  assert.equal(response.status, 400);
});

// Reject missing image
test("Reject multipart request without image", async (t) => {
  const url = await startTestServer(t);

  const response = await fetch(url, {
    method: "POST",
    body: new FormData(),
  });

  assert.equal(response.status, 400);
});

// Reject non-multipart request
test("Reject non-multipart image request", async (t) => {
  const url = await startTestServer(t);

  const response = await fetch(url, {
    method: "POST",

    headers: {
      "Content-Type": "application/json",
    },

    body: JSON.stringify({
      profileImage: "invalid",
    }),
  });

  assert.equal(response.status, 415);
});

// Reject unverified account
test("Reject image upload from unverified account", async (t) => {
  const url = await startTestServer(t, false);

  const response = await fetch(url, {
    method: "POST",
    body: await createImageForm(),
  });

  assert.equal(response.status, 403);
});

// Reject images exceeding decoded pixel limit
test("Reject image exceeding 25 megapixels", async () => {
  const image = await sharp({
    create: {
      width: 5001,
      height: 5000,
      channels: 3,
      background: "#38E88A",
    },
  })
    .png()
    .toBuffer();

  // Ensure rejection is not caused by the 5 MB limit
  assert.ok(image.length < 5 * 1024 * 1024);

  await assert.rejects(processProfileImage(image), /pixel|dimension/i);
});

// Reject animated WebP images
test("Reject animated WebP profile image", async () => {
  const width = 32;
  const height = 32;

  const firstFrame = Buffer.alloc(width * height * 3, 0);

  const secondFrame = Buffer.alloc(width * height * 3, 255);

  const animatedImage = await sharp(Buffer.concat([firstFrame, secondFrame]), {
    raw: {
      width,
      height: height * 2,
      channels: 3,
      pageHeight: height,
    },
  })
    .webp({
      loop: 0,
      delay: [100, 100],
    })
    .toBuffer();

  // Confirm test image actually contains two frames
  const metadata = await sharp(animatedImage).metadata();

  assert.equal(metadata.pages, 2);

  await assert.rejects(
    processProfileImage(animatedImage),
    /Animated images are not allowed/,
  );
});

// Reject animated PNG images
test("Reject animated PNG profile image", async () => {
  const animatedPng = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAACGFjVEwAAAACAAAAAPONk3AAAAAaZmNUTAAAAAAAAAACAAAAAgAAAAAAAAAAAAEACgAA6FTcAAAAABZJREFUeJxj/M/AwMDAwMTAwMDAwAAADR0BA2rCm+kAAAAaZmNUTAAAAAEAAAACAAAAAgAAAAAAAAAAAAEACgAAcyc21AAAABpmZEFUAAAAAnicY2Rg+M/AwMDEwMDAwMAAAAsfAQM5oA0PAAAAAElFTkSuQmCC",
    "base64",
  );

  // Confirm animation control chunk exists
  assert.ok(animatedPng.includes(Buffer.from("acTL")));

  await assert.rejects(
    processProfileImage(animatedPng),
    /Animated images are not allowed/,
  );
});
