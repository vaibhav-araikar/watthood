import test from "node:test";

import assert from "node:assert/strict";

import sharp from "sharp";

import { processProfileImage } from "../src/services/profileImage.service.js";

// Generate sample image for testing
const createTestImage = async (format) => {
  return await sharp({
    create: {
      width: 800,

      height: 600,

      channels: 3,

      background: "#38E88A",
    },
  })
    .toFormat(format)
    .toBuffer();
};

// Verify supported image formats
for (const format of ["jpeg", "png", "webp"]) {
  test(`Process valid ${format} profile image`, async () => {
    const originalImage = await createTestImage(format);

    const processedImage = await processProfileImage(originalImage);

    const metadata = await sharp(processedImage).metadata();

    assert.equal(metadata.format, "webp");

    assert.equal(metadata.width, 512);

    assert.equal(metadata.height, 512);

    assert.equal(metadata.exif, undefined);
  });
}

// Reject empty image
test("Reject empty profile image", async () => {
  await assert.rejects(
    processProfileImage(Buffer.alloc(0)),
    /Invalid image file/,
  );
});

// Reject non-image content
test("Reject invalid image content", async () => {
  const invalidImage = Buffer.from("This is not an image");

  await assert.rejects(
    processProfileImage(invalidImage),
    /Unsupported image format/,
  );
});

// Reject SVG image
test("Reject SVG profile image", async () => {
  const svgImage = Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"></svg>',
  );

  await assert.rejects(
    processProfileImage(svgImage),
    /Unsupported image format/,
  );
});

// Reject oversized image
test("Reject profile image exceeding 5 MB", async () => {
  const oversizedImage = Buffer.alloc(5 * 1024 * 1024 + 1);

  await assert.rejects(
    processProfileImage(oversizedImage),
    /Profile image must not exceed 5 MB/,
  );
});
