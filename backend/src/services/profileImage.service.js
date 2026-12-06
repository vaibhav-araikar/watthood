import sharp from "sharp";

import { MAX_PROFILE_IMAGE_SIZE } from "../middleware/upload.middleware.js";

export const PROFILE_IMAGE_DIMENSION = 512;

const MAX_IMAGE_PIXELS = 25_000_000;

const allowedFormats = ["jpeg", "png", "webp"];

// Identify image format from actual file content
const detectImageFormat = (buffer) => {
  // JPEG signature
  if (
    buffer.length >= 3 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff
  ) {
    return "jpeg";
  }

  // PNG signature
  const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  if (buffer.subarray(0, 8).equals(pngSignature)) {
    return "png";
  }

  // WebP signature
  if (
    buffer.length >= 12 &&
    buffer.toString("ascii", 0, 4) === "RIFF" &&
    buffer.toString("ascii", 8, 12) === "WEBP"
  ) {
    return "webp";
  }

  return null;
};

// Detect animated PNG images
const isAnimatedPng = (buffer) => {
  let offset = 8;

  while (offset + 12 <= buffer.length) {
    const chunkLength = buffer.readUInt32BE(offset);

    const chunkType = buffer.toString("ascii", offset + 4, offset + 8);

    const nextOffset = offset + chunkLength + 12;

    if (nextOffset > buffer.length) {
      throw new Error("Invalid PNG image");
    }

    if (chunkType === "acTL") {
      return true;
    }

    if (chunkType === "IEND") {
      break;
    }

    offset = nextOffset;
  }

  return false;
};

// Validate and process profile image
export const processProfileImage = async (imageBuffer) => {
  // Validate incoming image buffer
  if (!Buffer.isBuffer(imageBuffer) || imageBuffer.length === 0) {
    throw new Error("Invalid image file");
  }

  // Validate original image size
  if (imageBuffer.length > MAX_PROFILE_IMAGE_SIZE) {
    throw new Error("Profile image must not exceed 5 MB");
  }

  // Reject unsupported file signatures
  const detectedFormat = detectImageFormat(imageBuffer);

  if (!allowedFormats.includes(detectedFormat)) {
    throw new Error("Unsupported image format");
  }

  // Reject animated PNG images
  if (detectedFormat === "png" && isAnimatedPng(imageBuffer)) {
    throw new Error("Animated images are not allowed");
  }

  // Read and validate image metadata
  const image = sharp(imageBuffer, {
    failOn: "warning",

    limitInputPixels: MAX_IMAGE_PIXELS,

    animated: false,
  });

  const metadata = await image.metadata();

  // Validate detected image format
  if (metadata.format !== detectedFormat) {
    throw new Error("Invalid image format");
  }

  // Validate decoded image dimensions
  if (
    !metadata.width ||
    !metadata.height ||
    metadata.width * metadata.height > MAX_IMAGE_PIXELS
  ) {
    throw new Error("Image dimensions exceed allowed limits");
  }

  // Reject animated or multi-page images
  if (
    (metadata.pages || 1) > 1 ||
    metadata.delay?.length ||
    metadata.loop !== undefined
  ) {
    throw new Error("Animated images are not allowed");
  }

  // Correct orientation, resize and compress image
  const processedImage = await image
    .rotate()
    .resize(PROFILE_IMAGE_DIMENSION, PROFILE_IMAGE_DIMENSION, {
      fit: "cover",
      position: "centre",
    })
    .webp({
      quality: 85,
    })
    .toBuffer();

  return processedImage;
};
