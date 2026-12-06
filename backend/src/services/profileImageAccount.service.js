import User from "../models/user.model.js";

import { processProfileImage } from "./profileImage.service.js";

import {
  profileImageStorage,
  isValidProfileImageFilename,
} from "./profileImageStorage.service.js";

// Restrict local image storage to development
const ensureDevelopmentStorage = () => {
  if (
    process.env.NODE_ENV !== "development" ||
    process.env.MONGODB_DB_NAME !== "watthood_dev"
  ) {
    throw new Error("Profile image storage is unavailable");
  }
};

// Find an active email-verified user
const findEligibleUser = async (userId) => {
  return await User.findOne({
    _id: userId,
    accountStatus: "active",
    emailVerifiedAt: { $ne: null },
  });
};

// Safely remove an old profile image
const removeStoredImage = async (filename) => {
  if (!isValidProfileImageFilename(filename)) {
    return;
  }

  try {
    await profileImageStorage.remove(filename);
  } catch {
    console.error("WattHood profile image cleanup failed");
  }
};

// Upload or replace account profile image
export const replaceUserProfileImage = async (userId, imageBuffer) => {
  ensureDevelopmentStorage();

  const existingUser = await findEligibleUser(userId);

  if (!existingUser) {
    return {
      status: "account_unavailable",
    };
  }

  const previousImage = existingUser.profileImage ?? null;

  // Validate and process uploaded image
  let processedImage;

  try {
    processedImage = await processProfileImage(imageBuffer);
  } catch {
    return {
      status: "invalid_image",
    };
  }

  // Save processed image with a unique filename
  const filename = await profileImageStorage.save(processedImage);

  // Update only the authenticated user's profile image
  const updatedUser = await User.findOneAndUpdate(
    {
      _id: userId,
      accountStatus: "active",
      emailVerifiedAt: { $ne: null },

      // Prevent concurrent requests from replacing newer images
      profileImage: previousImage,
    },
    {
      $set: {
        profileImage: filename,
      },
    },
    {
      returnDocument: "after",
      runValidators: true,
    },
  );

  // Remove newly created image if the update did not match
  if (!updatedUser) {
    await removeStoredImage(filename);

    return {
      status: "update_conflict",
    };
  }

  // Remove previous image only after successful database update
  await removeStoredImage(previousImage);

  return {
    status: "updated",
    user: updatedUser,
  };
};

// Remove account profile image
export const removeUserProfileImage = async (userId) => {
  ensureDevelopmentStorage();

  const existingUser = await findEligibleUser(userId);

  if (!existingUser) {
    return {
      status: "account_unavailable",
    };
  }

  const previousImage = existingUser.profileImage ?? null;

  // Return successfully if no image exists
  if (!previousImage) {
    return {
      status: "removed",
      user: existingUser,
    };
  }

  // Clear image reference before deleting the stored file
  const updatedUser = await User.findOneAndUpdate(
    {
      _id: userId,
      accountStatus: "active",
      emailVerifiedAt: { $ne: null },
      profileImage: previousImage,
    },
    {
      $set: {
        profileImage: null,
      },
    },
    {
      returnDocument: "after",
      runValidators: true,
    },
  );

  if (!updatedUser) {
    return {
      status: "update_conflict",
    };
  }

  // Remove previous image after database update
  await removeStoredImage(previousImage);

  return {
    status: "removed",
    user: updatedUser,
  };
};

// Retrieve authenticated user's profile image
export const getUserProfileImage = async (userId) => {
  ensureDevelopmentStorage();

  const user = await findEligibleUser(userId);

  if (!user) {
    return {
      status: "account_unavailable",
    };
  }

  if (!isValidProfileImageFilename(user.profileImage)) {
    return {
      status: "not_found",
    };
  }

  try {
    const imageBuffer = await profileImageStorage.read(user.profileImage);

    return {
      status: "found",
      imageBuffer,
    };
  } catch (error) {
    if (error.code === "ENOENT") {
      return {
        status: "not_found",
      };
    }

    throw error;
  }
};
