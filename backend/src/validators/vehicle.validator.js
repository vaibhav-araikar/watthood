import { z } from "zod";

import { VEHICLE_TYPES, CONNECTOR_TYPES } from "../models/vehicle.model.js";

// Validate electric vehicle information
export const createVehicleSchema = z
  .object({
    manufacturer: z.string().trim().min(1).max(60),

    model: z.string().trim().min(1).max(80),

    nickname: z.string().trim().max(40).optional(),

    vehicleType: z.enum(VEHICLE_TYPES),

    batteryCapacityKWh: z.number().finite().min(0.1).max(500),

    connectorTypes: z
      .array(z.enum(CONNECTOR_TYPES))
      .min(1)
      .max(CONNECTOR_TYPES.length)
      .refine((values) => new Set(values).size === values.length, {
        message: "Duplicate charging connectors are not allowed",
      }),
  })
  .strict();

// Allow partial updates to existing vehicles
export const updateVehicleSchema = createVehicleSchema
  .partial()
  .refine((data) => Object.keys(data).length > 0, {
    message: "Provide at least one vehicle field to update",
  });

// Validate MongoDB vehicle identifiers
export const vehicleIdSchema = z
  .string()
  .regex(/^[a-fA-F0-9]{24}$/, "Invalid vehicle ID");
