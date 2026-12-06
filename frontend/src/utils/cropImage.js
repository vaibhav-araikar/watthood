// Maximum allowed original image size
const MAX_IMAGE_SIZE = 5 * 1024 * 1024;

// Supported image formats
const ALLOWED_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
];

// Validate original image before cropping
export const validateProfileImage = async (file) => {
  if (!ALLOWED_TYPES.includes(file.type)) {
    throw new Error(
      "Only JPG, PNG and WebP images are allowed.",
    );
  }

  if (file.size === 0) {
    throw new Error("Please select a valid image.");
  }

  if (file.size > MAX_IMAGE_SIZE) {
    throw new Error(
      "Profile picture must not exceed 5 MB.",
    );
  }

  const buffer = await file.arrayBuffer();

  const bytes = new Uint8Array(buffer);

  const view = new DataView(buffer);

  // Read image chunk identifier
  const readType = (offset) => {
    return String.fromCharCode(
      ...bytes.subarray(offset, offset + 4),
    );
  };

  // Validate JPEG signature
  if (file.type === "image/jpeg") {
    if (
      bytes[0] !== 255 ||
      bytes[1] !== 216 ||
      bytes[2] !== 255
    ) {
      throw new Error("Invalid JPEG image.");
    }
  }

  // Validate PNG signature and reject animated PNG
  if (file.type === "image/png") {
    const signature = [
      137, 80, 78, 71, 13, 10, 26, 10,
    ];

    if (
      !signature.every(
        (value, index) => bytes[index] === value,
      )
    ) {
      throw new Error("Invalid PNG image.");
    }

    let offset = 8;

    while (offset + 12 <= bytes.length) {
      const length = view.getUint32(offset);

      const type = readType(offset + 4);

      const end = offset + 12 + length;

      if (end > bytes.length) {
        throw new Error("Invalid PNG image.");
      }

      if (type === "acTL") {
        throw new Error(
          "Animated images are not allowed.",
        );
      }

      if (type === "IEND") {
        break;
      }

      offset = end;
    }
  }

  // Validate WebP signature and reject animated WebP
  if (file.type === "image/webp") {
    if (
      bytes.length < 12 ||
      readType(0) !== "RIFF" ||
      readType(8) !== "WEBP"
    ) {
      throw new Error("Invalid WebP image.");
    }

    let offset = 12;

    while (offset + 8 <= bytes.length) {
      const type = readType(offset);

      const length = view.getUint32(offset + 4, true);

      const end = offset + 8 + length;

      if (end > bytes.length) {
        throw new Error("Invalid WebP image.");
      }

      if (
        type === "ANIM" ||
        type === "ANMF" ||
        (
          type === "VP8X" &&
          length > 0 &&
          (bytes[offset + 8] & 2)
        )
      ) {
        throw new Error(
          "Animated images are not allowed.",
        );
      }

      offset = end + (length % 2);
    }
  }
};

// Load image from temporary object URL
const loadImage = (imageUrl) => {
  return new Promise((resolve, reject) => {
    const image = new Image();

    image.onload = () => resolve(image);

    image.onerror = () => {
      reject(new Error("Unable to load selected image."));
    };

    image.src = imageUrl;
  });
};

// Crop and rotate image into a square profile picture
export const createCroppedImage = async (
  imageUrl,
  croppedArea,
  rotation = 0,
) => {
  if (
    !croppedArea ||
    !Object.values(croppedArea).every(Number.isFinite) ||
    croppedArea.width <= 0 ||
    croppedArea.height <= 0
  ) {
    throw new Error("Please select a valid crop area.");
  }

  const image = await loadImage(imageUrl);

  const width = image.naturalWidth;

  const height = image.naturalHeight;

  // Restrict decoded image dimensions
  if (width * height > 25000000) {
    throw new Error(
      "Image resolution must not exceed 25 megapixels.",
    );
  }

  const radians = (rotation * Math.PI) / 180;

  // Calculate dimensions after rotation
  const rotatedWidth =
    Math.abs(Math.cos(radians) * width) +
    Math.abs(Math.sin(radians) * height);

  const rotatedHeight =
    Math.abs(Math.sin(radians) * width) +
    Math.abs(Math.cos(radians) * height);

  // Create final output canvas
  const canvas = document.createElement("canvas");

  canvas.width = 512;

  canvas.height = 512;

  const context = canvas.getContext("2d");

  if (!context) {
    throw new Error("Image cropping is unavailable.");
  }

  context.imageSmoothingEnabled = true;

  context.imageSmoothingQuality = "high";

  // Scale selected crop area to final output size
  context.scale(
    512 / croppedArea.width,
    512 / croppedArea.height,
  );

  // Position and rotate original image
  context.translate(
    rotatedWidth / 2 - croppedArea.x,
    rotatedHeight / 2 - croppedArea.y,
  );

  context.rotate(radians);

  // Draw selected image directly onto output canvas
  context.drawImage(
    image,
    -width / 2,
    -height / 2,
    width,
    height,
  );

  // Convert cropped image into a PNG file
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error("Unable to crop image."));

        return;
      }

      resolve(
        new File(
          [blob],
          "profile-cropped.png",
          { type: "image/png" },
        ),
      );
    }, "image/png");
  });
};
