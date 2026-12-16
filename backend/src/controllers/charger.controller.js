import {
  createChargerSchema,
  updateChargerSchema,
  chargerIdSchema,
  confirmChargerLocationSchema,
} from "../validators/charger.validator.js";

import {
  createCharger,
  getChargers,
  getCharger,
  updateCharger,
  archiveCharger,
  confirmChargerLocation,
  submitCharger,
  updateChargerAvailability,
} from "../services/charger.service.js";

import {
  submitChargerSchema,
  updateChargerAvailabilitySchema,
} from "../validators/chargerLifecycle.validator.js";

// Return consistent validation errors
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

// Handle known charger operation errors
const handleChargerError = (error, res, next) => {
  const statuses = {
    HOST_NOT_APPROVED: 403,
    CHARGER_NOT_FOUND: 404,
    CHARGER_NOT_EDITABLE: 409,
    INVALID_CHARGER: 400,
    CHARGER_LOCATION_CONFLICT: 409,
    CHARGER_REVISION_CONFLICT: 409,
    CHARGER_NOT_READY: 400,
    CHARGER_NOT_APPROVED: 409,
    CHARGER_LOCATION_NOT_VERIFIED: 409,
    CHARGER_OCCUPIED: 409,
    CHARGER_BOOKING_CONFLICT: 409,
  };

  const status = statuses[error.code];

  if (!status) {
    return next(error);
  }

  return res.status(status).json({
    success: false,
    code: error.code,
    message: error.message,

    ...(error.missing && {
      missing: error.missing,
    }),
  });
};

// Register new charging equipment
export const addCharger = async (req, res, next) => {
  try {
    const result = createChargerSchema.safeParse(req.body);

    if (!result.success) {
      return sendValidationError(res, result.error);
    }

    const charger = await createCharger(req.auth.userId, result.data);

    return res.status(201).json({
      success: true,
      message: "Charger draft created successfully",
      data: { charger },
    });
  } catch (error) {
    return handleChargerError(error, res, next);
  }
};

// Retrieve authenticated host chargers
export const listChargers = async (req, res, next) => {
  try {
    const chargers = await getChargers(req.auth.userId);

    return res.status(200).json({
      success: true,
      message: "Chargers fetched successfully",
      data: { chargers },
    });
  } catch (error) {
    return handleChargerError(error, res, next);
  }
};

// Retrieve individual charging equipment information
export const getChargerDetails = async (req, res, next) => {
  try {
    const result = chargerIdSchema.safeParse(req.params.id);

    if (!result.success) {
      return sendValidationError(res, result.error);
    }

    const charger = await getCharger(req.auth.userId, result.data);

    if (!charger) {
      return res.status(404).json({
        success: false,
        message: "Charger not found",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Charger fetched successfully",
      data: { charger },
    });
  } catch (error) {
    return handleChargerError(error, res, next);
  }
};

// Update charger draft information
export const editCharger = async (req, res, next) => {
  try {
    const idResult = chargerIdSchema.safeParse(req.params.id);

    if (!idResult.success) {
      return sendValidationError(res, idResult.error);
    }

    const result = updateChargerSchema.safeParse(req.body);

    if (!result.success) {
      return sendValidationError(res, result.error);
    }

    const charger = await updateCharger(
      req.auth.userId,
      idResult.data,
      result.data,
    );

    return res.status(200).json({
      success: true,
      message: "Charger updated successfully",
      data: { charger },
    });
  } catch (error) {
    return handleChargerError(error, res, next);
  }
};

// Archive charger draft
export const removeCharger = async (req, res, next) => {
  try {
    const result = chargerIdSchema.safeParse(req.params.id);

    if (!result.success) {
      return sendValidationError(res, result.error);
    }

    await archiveCharger(req.auth.userId, result.data);

    return res.status(200).json({
      success: true,
      message: "Charger removed successfully",
    });
  } catch (error) {
    return handleChargerError(error, res, next);
  }
};

// Confirm the installed location of charging equipment
export const confirmMyChargerLocation = async (req, res, next) => {
  try {
    const idResult = chargerIdSchema.safeParse(req.params.id);

    if (!idResult.success) {
      return sendValidationError(res, idResult.error);
    }

    const result = confirmChargerLocationSchema.safeParse(req.body);

    if (!result.success) {
      return sendValidationError(res, result.error);
    }

    const charger = await confirmChargerLocation(
      req.auth.userId,
      idResult.data,
      result.data,
    );

    return res.status(200).json({
      success: true,
      message: "Charger location confirmed successfully",

      data: {
        charger,
      },
    });
  } catch (error) {
    return handleChargerError(error, res, next);
  }
};

// Submit charger application for independent verification
export const submitMyCharger = async (req, res, next) => {
  try {
    const idResult = chargerIdSchema.safeParse(req.params.id);

    if (!idResult.success) {
      return sendValidationError(res, idResult.error);
    }

    const result = submitChargerSchema.safeParse(req.body);

    if (!result.success) {
      return sendValidationError(res, result.error);
    }

    const charger = await submitCharger(
      req.auth.userId,
      idResult.data,
      result.data,
    );

    return res.status(200).json({
      success: true,
      message: "Charger submitted for verification",

      data: {
        charger,
      },
    });
  } catch (error) {
    return handleChargerError(error, res, next);
  }
};

// Update approved charger availability
export const updateMyChargerAvailability = async (req, res, next) => {
  try {
    const idResult = chargerIdSchema.safeParse(req.params.id);

    if (!idResult.success) {
      return sendValidationError(res, idResult.error);
    }

    const result = updateChargerAvailabilitySchema.safeParse(req.body);

    if (!result.success) {
      return sendValidationError(res, result.error);
    }

    const charger = await updateChargerAvailability(
      req.auth.userId,
      idResult.data,
      result.data,
    );

    return res.status(200).json({
      success: true,
      message: "Charger availability updated successfully",

      data: {
        charger,
      },
    });
  } catch (error) {
    return handleChargerError(error, res, next);
  }
};
