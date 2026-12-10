import {
  createVehicleSchema,
  updateVehicleSchema,
  vehicleIdSchema,
} from "../validators/vehicle.validator.js";

import {
  createVehicle,
  getVehicles,
  getVehicle,
  updateVehicle,
  archiveVehicle,
  setDefaultVehicle,
} from "../services/vehicle.service.js";

// Return validation errors consistently
const sendValidationError = (res, error) => {
  return res.status(400).json({
    success: false,
    message: "Validation failed",
    errors: error.issues.map((issue) => ({
      field: issue.path.join("."),
      message: issue.message,
    })),
  });
};

// Return a generic vehicle not found response
const sendNotFound = (res) => {
  return res.status(404).json({
    success: false,
    message: "Vehicle not found",
  });
};

// Add a new electric vehicle
export const addVehicle = async (req, res, next) => {
  try {
    res.set("Cache-Control", "no-store");

    const result = createVehicleSchema.safeParse(req.body);

    if (!result.success) {
      return sendValidationError(res, result.error);
    }

    const vehicle = await createVehicle(req.auth.userId, result.data);

    return res.status(201).json({
      success: true,
      message: "Vehicle added successfully",
      data: {
        vehicle,
      },
    });
  } catch (error) {
    next(error);
  }
};

// Fetch vehicles belonging to the authenticated user
export const listVehicles = async (req, res, next) => {
  try {
    res.set("Cache-Control", "no-store");

    const vehicles = await getVehicles(req.auth.userId);

    return res.status(200).json({
      success: true,
      message: "Vehicles fetched successfully",
      data: {
        vehicles,
      },
    });
  } catch (error) {
    next(error);
  }
};

// Fetch individual vehicle information
export const getVehicleDetails = async (req, res, next) => {
  try {
    res.set("Cache-Control", "no-store");

    const result = vehicleIdSchema.safeParse(req.params.id);

    if (!result.success) {
      return sendValidationError(res, result.error);
    }

    const vehicle = await getVehicle(req.auth.userId, result.data);

    if (!vehicle) {
      return sendNotFound(res);
    }

    return res.status(200).json({
      success: true,
      message: "Vehicle fetched successfully",
      data: {
        vehicle,
      },
    });
  } catch (error) {
    next(error);
  }
};

// Update existing vehicle information
export const editVehicle = async (req, res, next) => {
  try {
    res.set("Cache-Control", "no-store");

    const idResult = vehicleIdSchema.safeParse(req.params.id);

    if (!idResult.success) {
      return sendValidationError(res, idResult.error);
    }

    const result = updateVehicleSchema.safeParse(req.body);

    if (!result.success) {
      return sendValidationError(res, result.error);
    }

    const vehicle = await updateVehicle(
      req.auth.userId,
      idResult.data,
      result.data,
    );

    if (!vehicle) {
      return sendNotFound(res);
    }

    return res.status(200).json({
      success: true,
      message: "Vehicle updated successfully",
      data: {
        vehicle,
      },
    });
  } catch (error) {
    next(error);
  }
};

// Remove vehicle from the active vehicle list
export const removeVehicle = async (req, res, next) => {
  try {
    res.set("Cache-Control", "no-store");

    const result = vehicleIdSchema.safeParse(req.params.id);

    if (!result.success) {
      return sendValidationError(res, result.error);
    }

    const removed = await archiveVehicle(req.auth.userId, result.data);

    if (!removed) {
      return sendNotFound(res);
    }

    return res.status(200).json({
      success: true,
      message: "Vehicle removed successfully",
    });
  } catch (error) {
    next(error);
  }
};

// Select the default electric vehicle
export const selectDefaultVehicle = async (req, res, next) => {
  try {
    res.set("Cache-Control", "no-store");

    const result = vehicleIdSchema.safeParse(req.params.id);

    if (!result.success) {
      return sendValidationError(res, result.error);
    }

    const vehicle = await setDefaultVehicle(req.auth.userId, result.data);

    if (!vehicle) {
      return sendNotFound(res);
    }

    return res.status(200).json({
      success: true,
      message: "Default vehicle updated successfully",
      data: {
        vehicle,
      },
    });
  } catch (error) {
    if (error.code === "DEFAULT_VEHICLE_CONFLICT") {
      return res.status(409).json({
        success: false,
        message: error.message,
      });
    }

    next(error);
  }
};
