import User from "../models/user.model.js";

import { hashPassword, comparePassword } from "../utils/password.js";

import { generateAccessToken, ACCESS_TOKEN_EXPIRY } from "../utils/jwt.js";

// Register a new user
export const registerUser = async (userData) => {
  const { name, email, phone, password } = userData;

  // Convert password into a secure hash
  const passwordHash = await hashPassword(password);

  // Create a new user
  const user = await User.create({
    name,
    email,
    phone,
    passwordHash,
  });

  // Return only required user information
  return {
    id: user._id.toString(),
    name: user.name,
    email: user.email,
    phone: user.phone,
    role: user.role,

    emailVerified: Boolean(user.emailVerifiedAt),
    phoneVerified: Boolean(user.phoneVerifiedAt),
  };
};

// Login an existing user
export const loginUser = async (loginData) => {
  const { identifier, password } = loginData;

  // Find user using email or phone
  const searchQuery = identifier.includes("@")
    ? { email: identifier }
    : { phone: identifier };

  const user = await User.findOne(searchQuery).select("+passwordHash");

  // Perform password work even if user does not exist
  if (!user) {
    await hashPassword(password);
    return null;
  }

  // Verify entered password
  const isPasswordCorrect = await comparePassword(password, user.passwordHash);

  if (!isPasswordCorrect || user.accountStatus !== "active") {
    return null;
  }

  // Check account verification
  const isVerified = Boolean(user.emailVerifiedAt && user.phoneVerifiedAt);

  // Generate access token
  const accessToken = generateAccessToken(user._id, isVerified);

  // Update last login time
  user.lastLoginAt = new Date();

  await user.save();

  // Return safe user information
  return {
    accessToken,
    tokenType: "Bearer",
    expiresIn: ACCESS_TOKEN_EXPIRY,

    user: {
      id: user._id.toString(),
      name: user.name,
      email: user.email,
      phone: user.phone,
      role: user.role,

      emailVerified: Boolean(user.emailVerifiedAt),
      phoneVerified: Boolean(user.phoneVerifiedAt),

      verificationRequired: !isVerified,
    },
  };
};
