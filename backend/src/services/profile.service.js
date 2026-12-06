import User from "../models/user.model.js";

// Update authenticated user profile
export const updateUserProfile = async (userId, profileData) => {
  const { name } = profileData;

  // Update only permitted profile fields
  const user = await User.findOneAndUpdate(
    {
      _id: userId,
      accountStatus: "active",
      emailVerifiedAt: { $ne: null },
    },
    {
      $set: {
        name,
      },
    },
    {
      returnDocument: "after",
      runValidators: true,
    },
  );

  return user;
};
