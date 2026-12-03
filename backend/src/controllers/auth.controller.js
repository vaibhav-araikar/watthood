import { registerSchema, loginSchema } from "../validators/auth.validator.js";

import { registerUser, loginUser } from "../services/auth.service.js";

// Handle user registration request
export const register = async (req, res, next) => {
  try {
    // Validate incoming registration data
    const result = registerSchema.safeParse(req.body);

    if (!result.success) {
      const errors = result.error.issues.map((issue) => ({
        field: issue.path.join("."),
        message: issue.message,
      }));

      return res.status(400).json({
        success: false,
        message: "Validation failed",
        errors,
      });
    }

    // Register user through authentication service
    const user = await registerUser(result.data);

    return res.status(201).json({
      success: true,
      message: "Test account created. Verification pending.",
      data: {
        user,
      },
    });
  } catch (error) {
    // Handle duplicate email or phone number
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "Unable to register with these details",
      });
    }

    // Forward unexpected errors
    next(error);
  }
};

// Handle user login request
export const login = async (req, res, next) => {
  try {
    // Prevent caching of authentication responses
    res.set("Cache-Control", "no-store");

    // Validate incoming login data
    const result = loginSchema.safeParse(req.body);

    if (!result.success) {
      const errors = result.error.issues.map((issue) => ({
        field: issue.path.join("."),
        message: issue.message,
      }));

      return res.status(400).json({
        success: false,
        message: "Validation failed",
        errors,
      });
    }

    // Authenticate user
    const data = await loginUser(result.data);

    if (!data) {
      return res.status(401).json({
        success: false,
        message: "Invalid login credentials",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Login successful",
      data,
    });
  } catch (error) {
    // Forward unexpected errors
    next(error);
  }
};
