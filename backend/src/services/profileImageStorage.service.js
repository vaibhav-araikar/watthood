import { randomUUID } from "node:crypto";

import { mkdir, open, readFile, unlink } from "node:fs/promises";

import path from "node:path";

import { fileURLToPath } from "node:url";

// Resolve profile image storage directory
const storageDirectory = fileURLToPath(
  new URL("../../storage/profile-images/", import.meta.url),
);

// Validate generated profile image filename
export const isValidProfileImageFilename = (filename) => {
  return (
    typeof filename === "string" &&
    /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}\.webp$/.test(
      filename,
    )
  );
};

// Create profile image storage
export const createProfileImageStorage = (directory) => {
  // Resolve only validated filenames
  const getImagePath = (filename) => {
    if (!isValidProfileImageFilename(filename)) {
      throw new Error("Invalid profile image filename");
    }

    return path.join(directory, filename);
  };

  // Save processed profile image
  const save = async (imageBuffer) => {
    if (!Buffer.isBuffer(imageBuffer) || imageBuffer.length === 0) {
      throw new Error("Invalid processed profile image");
    }

    await mkdir(directory, { recursive: true });

    // Generate a unique filename
    const filename = `${randomUUID()}.webp`;

    const imagePath = getImagePath(filename);

    // Prevent overwriting an existing image
    const file = await open(imagePath, "wx", 0o600);

    try {
      try {
        await file.writeFile(imageBuffer);
      } finally {
        await file.close();
      }
    } catch (error) {
      // Remove incomplete file if writing fails
      await unlink(imagePath).catch(() => {});

      throw error;
    }

    return filename;
  };

  // Read stored profile image
  const read = async (filename) => {
    return await readFile(getImagePath(filename));
  };

  // Delete stored profile image
  const remove = async (filename) => {
    try {
      await unlink(getImagePath(filename));

      return true;
    } catch (error) {
      // Ignore images that are already removed
      if (error.code === "ENOENT") {
        return false;
      }

      throw error;
    }
  };

  return {
    save,
    read,
    remove,
  };
};

// Initialize local profile image storage
export const profileImageStorage = createProfileImageStorage(storageDirectory);
