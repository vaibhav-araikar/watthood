import {
  createHostSchema,
  updateHostSchema,
} from "../validators/host.validator.js";

import {
  getHostApplication,
  createHostApplication,
  updateHostApplication,
  submitHostApplication,
} from "../services/host.service.js";

// Return consistent validation errors
const sendValidationError = (res, issues) => {
  return res.status(400).json({
    success: false,
    message: "Validation failed",

    errors: issues.map((issue) => ({
      field: issue.path.join("."),
      message: issue.message,
    })),
  });
};

// Handle known host application errors
const handleHostError = (error, res, next) => {
  const statuses = {
    HOST_NOT_FOUND: 404,
    HOST_ALREADY_EXISTS: 409,
    HOST_NOT_EDITABLE: 409,
    HOST_ROLE_CONFLICT: 409,
    HOST_SUBMISSION_CONFLICT: 409,
    INVALID_HOST_APPLICATION: 400,
  };

  const status = statuses[error.code];

  if (!status) {
    return next(error);
  }

  return res.status(status).json({
    success: false,
    code: error.code,
    message: error.message,

    ...(error.issues && {
      errors: error.issues.map((issue) => ({
        field: issue.path.join("."),
        message: issue.message,
      })),
    }),
  });
};

// Retrieve authenticated user's host application
export const getMyHost = async (req, res, next) => {
  try {
    const application = await getHostApplication(req.auth.userId);

    return res.status(200).json({
      success: true,
      message: "Host application fetched successfully",

      data: {
        application,
      },
    });
  } catch (error) {
    return handleHostError(error, res, next);
  }
};

// Create host application draft
export const createHost = async (req, res, next) => {
  try {
    const result = createHostSchema.safeParse(req.body);

    if (!result.success) {
      return sendValidationError(res, result.error.issues);
    }

    const application = await createHostApplication(
      req.auth.userId,
      result.data,
    );

    return res.status(201).json({
      success: true,
      message: "Host application draft created successfully",

      data: {
        application,
      },
    });
  } catch (error) {
    return handleHostError(error, res, next);
  }
};

// Update host application draft
export const updateMyHost = async (req, res, next) => {
  try {
    const result = updateHostSchema.safeParse(req.body);

    if (!result.success) {
      return sendValidationError(res, result.error.issues);
    }

    const application = await updateHostApplication(
      req.auth.userId,
      result.data,
    );

    return res.status(200).json({
      success: true,
      message: "Host application updated successfully",

      data: {
        application,
      },
    });
  } catch (error) {
    return handleHostError(error, res, next);
  }
};

// Submit host application for admin review
export const submitMyHost = async (req, res, next) => {
  try {
    const body = req.body ?? {};

    if (
      typeof body !== "object" ||
      Array.isArray(body) ||
      Object.keys(body).length > 0
    ) {
      return res.status(400).json({
        success: false,
        message: "Application submission requires an empty request body.",
      });
    }

    const result = await submitHostApplication(req.auth.userId);

    return res.status(200).json({
      success: true,
      message: "Host application submitted for review",
      data: result,
    });
  } catch (error) {
    return handleHostError(error, res, next);
  }
};
