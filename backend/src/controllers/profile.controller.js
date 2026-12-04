import { getPermissions } from "../utils/permissions.js";

// Get authenticated user profile
export const getProfile = (req, res) => {
  res.set("Cache-Control", "no-store");

  const user = req.user;

  const isVerified = Boolean(user.emailVerifiedAt && user.phoneVerifiedAt);

  return res.status(200).json({
    success: true,
    message: "Profile fetched successfully",

    data: {
      user: {
        id: user._id.toString(),

        name: user.name,

        email: user.email,

        phone: user.phone,

        role: user.role,

        profileImage: user.profileImage,

        accountStatus: user.accountStatus,

        emailVerified: Boolean(user.emailVerifiedAt),

        phoneVerified: Boolean(user.phoneVerifiedAt),

        verificationRequired: !isVerified,

        lastLoginAt: user.lastLoginAt,

        createdAt: user.createdAt,

        updatedAt: user.updatedAt,
      },
    },
  });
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
