import User from "../models/user.model.js";
import mongoose from "mongoose";
import { hashPassword, comparePassword } from "../utils/password.js";
import { createSession } from "./session.service.js";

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
  };
};

// Login an existing user
export const loginUser = async (loginData, userAgent) => {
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

  return await mongoose.connection.transaction(async (session) => {
    // Update last login time
    const currentUser = await User.findOneAndUpdate(
      {
        _id: user._id,
        passwordHash: user.passwordHash,
        // Prevent a login started with an old email from creating a new session
        email: user.email,
        accountStatus: "active",
      },
      {
        $set: {
          lastLoginAt: new Date(),
        },
        $inc: {
          __v: 1,
        },
      },
      {
        session,
        returnDocument: "after",
      },
    );

    if (!currentUser) {
      return null;
    }

    // Create authentication session
    return await createSession(currentUser, userAgent, session);
  });
};
