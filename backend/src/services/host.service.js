import mongoose from "mongoose";

import Host from "../models/host.model.js";
import User from "../models/user.model.js";

import { submitHostSchema } from "../validators/host.validator.js";

// Generate consistent host application errors
const hostError = (code, message) => {
  const error = new Error(message);
  error.code = code;
  return error;
};

// Return host application information to its authenticated owner
export const formatHost = (host) => {
  if (!host) {
    return null;
  }

  return {
    id: host._id.toString(),
    displayName: host.displayName,
    propertyType: host.propertyType,
    propertyAuthorization: host.propertyAuthorization,
    address: host.address,
    declarations: host.declarations,
    status: host.status,
    submittedAt: host.submittedAt,
    activationMethod: host.activationMethod ?? null,
    hostEmailVerifiedAt: host.hostEmailVerifiedAt ?? null,
    reviewedAt: host.reviewedAt,
    reviewNotes: host.reviewNotes,
    createdAt: host.createdAt,
    updatedAt: host.updatedAt,
  };
};

// Allow only editable host application fields
const getEditableFields = (data) => {
  const allowedFields = [
    "displayName",
    "propertyType",
    "propertyAuthorization",
    "address",
    "declarations",
  ];

  const result = {};

  for (const field of allowedFields) {
    if (Object.hasOwn(data, field)) {
      result[field] = data[field];
    }
  }

  return result;
};

// Retrieve host application belonging to authenticated user
export const getHostApplication = async (userId) => {
  const host = await Host.findOne({
    userId,
  }).lean();

  return formatHost(host);
};

// Create a new host application draft
export const createHostApplication = async (userId, data) => {
  try {
    const host = await Host.create({
      ...getEditableFields(data),
      userId,
      status: "draft",
    });

    return formatHost(host);
  } catch (error) {
    // Prevent duplicate host applications
    if (error.code === 11000 && error.keyPattern?.userId === 1) {
      throw hostError(
        "HOST_ALREADY_EXISTS",
        "A host application already exists for your account.",
      );
    }

    throw error;
  }
};

// Update an existing draft application
export const updateHostApplication = async (userId, data) => {
  const updates = getEditableFields(data);

  if (Object.keys(updates).length === 0) {
    throw hostError(
      "INVALID_HOST_APPLICATION",
      "No valid application updates provided.",
    );
  }

  // Submitted applications cannot be modified
  const host = await Host.findOneAndUpdate(
    {
      userId,
      status: "draft",
    },
    {
      $set: updates,
    },
    {
      returnDocument: "after",
      runValidators: true,
    },
  ).lean();

  if (!host) {
    const existingHost = await Host.exists({ userId });

    if (!existingHost) {
      throw hostError("HOST_NOT_FOUND", "Host application not found.");
    }

    throw hostError(
      "HOST_NOT_EDITABLE",
      "Only draft applications can be edited.",
    );
  }

  return formatHost(host);
};

// Submit host application and update user role atomically
export const submitHostApplication = async (userId) => {
  return mongoose.connection.transaction(async (session) => {
    const host = await Host.findOne({
      userId,
    })
      .session(session)
      .lean();

    if (!host) {
      throw hostError("HOST_NOT_FOUND", "Host application not found.");
    }

    if (host.status !== "draft") {
      throw hostError(
        "HOST_NOT_EDITABLE",
        "This application has already been submitted or reviewed.",
      );
    }

    // Validate saved application before submission
    const validation = submitHostSchema.safeParse(getEditableFields(host));

    if (!validation.success) {
      const error = hostError(
        "INVALID_HOST_APPLICATION",
        "Complete all application details and declarations.",
      );

      error.issues = validation.error.issues;

      throw error;
    }

    // Update only an active and verified driver account
    const userResult = await User.updateOne(
      {
        _id: userId,
        role: "driver",
        accountStatus: "active",
        emailVerifiedAt: {
          $ne: null,
        },
      },
      {
        $set: {
          role: "pending_host",
        },
      },
      {
        session,
        runValidators: true,
      },
    );

    if (userResult.matchedCount !== 1) {
      throw hostError(
        "HOST_ROLE_CONFLICT",
        "Your account is not eligible to submit this application.",
      );
    }

    // Submit application within the same database transaction
    const updatedHost = await Host.findOneAndUpdate(
      {
        _id: host._id,
        userId,
        status: "draft",
      },
      {
        $set: {
          status: "pending_review",
          submittedAt: new Date(),
        },
      },
      {
        session,
        returnDocument: "after",
        runValidators: true,
      },
    ).lean();

    if (!updatedHost) {
      throw hostError(
        "HOST_SUBMISSION_CONFLICT",
        "Application status has changed. Please try again.",
      );
    }

    return {
      application: formatHost(updatedHost),
      role: "pending_host",
    };
  });
};
