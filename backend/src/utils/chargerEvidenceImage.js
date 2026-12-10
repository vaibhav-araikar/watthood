import sharp from "sharp";

import { MAX_EVIDENCE_BYTES } from "../models/chargerEvidence.schema.js";

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

const MAX_PIXELS = 25_000_000;

const supportedFormats = {
  "image/jpeg": "jpeg",
  "image/png": "png",
  "image/webp": "webp",
};

// Generate safe image validation errors
const invalidImage = () => {
  const error = new Error("Invalid or unsupported charger evidence image.");

  error.code = "INVALID_EVIDENCE_IMAGE";

  return error;
};

// Detect animated PNG files using PNG chunk headers
const isAnimatedPng = (buffer) => {
  let offset = 8;

  while (offset + 12 <= buffer.length) {
    const length = buffer.readUInt32BE(offset);

    if (offset + length + 12 > buffer.length) {
      break;
    }

    const type = buffer.toString("ascii", offset + 4, offset + 8);

    if (type === "acTL") {
      return true;
    }

    if (type === "IEND") {
      break;
    }

    offset += length + 12;
  }

  return false;
};

// Validate and process private charger evidence
export const processChargerEvidence = async (buffer, mimeType) => {
  if (
    !Buffer.isBuffer(buffer) ||
    buffer.length === 0 ||
    buffer.length > MAX_UPLOAD_BYTES ||
    !Object.hasOwn(supportedFormats, mimeType)
  ) {
    throw invalidImage();
  }

  try {
    const options = {
      limitInputPixels: MAX_PIXELS,
      failOn: "warning",
    };

    const metadata = await sharp(buffer, options).metadata();

    // Validate the actual image format and dimensions
    if (
      metadata.format !== supportedFormats[mimeType] ||
      !metadata.width ||
      !metadata.height ||
      metadata.width * metadata.height > MAX_PIXELS ||
      (metadata.pages ?? 1) > 1 ||
      (metadata.format === "png" && isAnimatedPng(buffer))
    ) {
      throw invalidImage();
    }

    // Re-encode image without retaining private metadata
    const image = await sharp(buffer, options)
      .rotate()
      .resize({
        width: 1600,
        height: 1600,
        fit: "inside",
        withoutEnlargement: true,
      })
      .webp({ quality: 82 })
      .toBuffer();

    if (image.length === 0 || image.length > MAX_EVIDENCE_BYTES) {
      throw invalidImage();
    }

    return {
      image,
      contentType: "image/webp",
      uploadedAt: new Date(),
    };
  } catch {
    throw invalidImage();
  }
};
