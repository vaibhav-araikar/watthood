import { getPermissions } from "../utils/permissions.js";

import { updateProfileSchema } from "../validators/profile.validator.js";

import { updateUserProfile } from "../services/profile.service.js";

// Return only permitted user profile information
const formatUserProfile = (user) => {
  const isVerified = Boolean(user.emailVerifiedAt);

  return {
    id: user._id.toString(),

    name: user.name,

    email: user.email,

    phone: user.phone,

    role: user.role,

    profileImage: user.profileImage,

    accountStatus: user.accountStatus,

    emailVerified: isVerified,

    verificationRequired: !isVerified,

    lastLoginAt: user.lastLoginAt,

    createdAt: user.createdAt,

    updatedAt: user.updatedAt,
  };
};

// Get authenticated user profile
export const getProfile = (req, res) => {
  res.set("Cache-Control", "no-store");

  return res.status(200).json({
    success: true,
    message: "Profile fetched successfully",

    data: {
      user: formatUserProfile(req.user),
    },
  });
};

// Update authenticated user profile
export const updateProfile = async (req, res, next) => {
  try {
    res.set("Cache-Control", "no-store");

    // Validate incoming profile data
    const result = updateProfileSchema.safeParse(req.body);

    if (!result.success) {
      const errors = result.error.issues.map((issue) => ({
        field: issue.path.join("."),
        message: issue.message,
      }));

      return res.status(400).json({
        success: false,
        message: "Profile validation failed",
        errors,
      });
    }

    // Update only the authenticated user's profile
    const user = await updateUserProfile(req.auth.userId, result.data);

    if (!user) {
      return res.status(403).json({
        success: false,
        message: "Profile update is unavailable",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Profile updated successfully",

      data: {
        user: formatUserProfile(user),
      },
    });
  } catch (error) {
    next(error);
  }
};

// Get authenticated user permissions
export const getUserPermissions = (req, res) => {
  res.set("Cache-Control", "no-store");

  return res.status(200).json({
    success: true,
    message: "Permissions fetched successfully",

    data: {
      role: req.user.role,

      permissions: getPermissions(req.user),
    },
  });
};
