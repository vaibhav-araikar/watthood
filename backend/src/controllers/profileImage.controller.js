import {
  replaceUserProfileImage,
  removeUserProfileImage,
  getUserProfileImage,
} from "../services/profileImageAccount.service.js";

import { uploadProfileImage } from "../middleware/upload.middleware.js";

// Track active image uploads
const activeUploads = new Set();

const MAX_CONCURRENT_UPLOADS = 2;

// Restrict profile image storage to local development
export const requireDevelopmentImageStorage = (req, res, next) => {
  res.set("Cache-Control", "no-store");

  const isLocalRequest = ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(
    req.socket.remoteAddress,
  );

  if (
    !isLocalRequest ||
    process.env.NODE_ENV !== "development" ||
    process.env.MONGODB_DB_NAME !== "watthood_dev"
  ) {
    return res.status(403).json({
      success: false,
      message: "Profile image storage is unavailable",
    });
  }

  next();
};

// Handle profile image upload or replacement
const replaceProfileImage = async (req, res) => {
  const result = await replaceUserProfileImage(
    req.auth.userId,
    req.file.buffer,
  );

  if (result.status === "account_unavailable") {
    return res.status(403).json({
      success: false,
      message: "Profile image update is unavailable",
    });
  }

  if (result.status === "invalid_image") {
    return res.status(400).json({
      success: false,
      message: "Invalid or unsupported profile image",
    });
  }

  if (result.status === "update_conflict") {
    return res.status(409).json({
      success: false,
      message: "Profile image changed. Please try again",
    });
  }

  if (result.status !== "updated") {
    throw new Error("Unexpected profile image update result");
  }

  return res.status(200).json({
    success: true,
    message: "Profile image updated successfully",

    data: {
      profileImage: result.user.profileImage,
    },
  });
};

// Limit concurrent uploads and process uploaded image
export const uploadAndReplaceProfileImage = (req, res, next) => {
  const userId = req.auth.userId;

  // Prevent multiple simultaneous uploads from one account
  if (activeUploads.has(userId)) {
    return res.status(409).json({
      success: false,
      message: "A profile image upload is already in progress",
    });
  }

  // Limit simultaneous uploads across the application
  if (activeUploads.size >= MAX_CONCURRENT_UPLOADS) {
    res.set("Retry-After", "5");

    return res.status(503).json({
      success: false,
      message: "Image processing is busy. Please try again",
    });
  }

  activeUploads.add(userId);

  let processingStarted = false;
  let released = false;

  // Release the upload slot safely
  const releaseUpload = () => {
    if (!released) {
      activeUploads.delete(userId);
      released = true;
    }
  };

  // Release slot if upload ends before image processing starts
  const handleResponseEnd = () => {
    if (!processingStarted) {
      releaseUpload();
    }
  };

  res.once("finish", handleResponseEnd);
  res.once("close", handleResponseEnd);

  try {
    uploadProfileImage(req, res, () => {
      if (released || res.destroyed || res.writableEnded) {
        releaseUpload();
        return;
      }

      processingStarted = true;

      // Keep upload slot active until image processing completes
      Promise.resolve()
        .then(() => replaceProfileImage(req, res))
        .catch(next)
        .finally(releaseUpload);
    });
  } catch (error) {
    releaseUpload();
    next(error);
  }
};

// Retrieve authenticated user's profile image
export const getProfileImage = async (req, res, next) => {
  try {
    res.set("Cache-Control", "private, no-store");

    const result = await getUserProfileImage(req.auth.userId);

    if (result.status === "account_unavailable") {
      return res.status(403).json({
        success: false,
        message: "Profile image is unavailable",
      });
    }

    if (result.status === "not_found") {
      return res.status(404).json({
        success: false,
        message: "Profile image not found",
      });
    }

    if (result.status !== "found") {
      throw new Error("Unexpected profile image result");
    }

    // Return processed WebP image
    res.set("Content-Type", "image/webp");
    res.set("X-Content-Type-Options", "nosniff");
    res.set("Content-Disposition", "inline");

    return res.status(200).send(result.imageBuffer);
  } catch (error) {
    next(error);
  }
};

// Remove authenticated user's profile image
export const deleteProfileImage = async (req, res, next) => {
  try {
    res.set("Cache-Control", "no-store");

    const result = await removeUserProfileImage(req.auth.userId);

    if (result.status === "account_unavailable") {
      return res.status(403).json({
        success: false,
        message: "Profile image removal is unavailable",
      });
    }

    if (result.status === "update_conflict") {
      return res.status(409).json({
        success: false,
        message: "Profile image changed. Please try again",
      });
    }

    if (result.status !== "removed") {
      throw new Error("Unexpected profile image removal result");
    }

    return res.status(200).json({
      success: true,
      message: "Profile image removed successfully",

      data: {
        profileImage: null,
      },
    });
  } catch (error) {
    next(error);
  }
};
