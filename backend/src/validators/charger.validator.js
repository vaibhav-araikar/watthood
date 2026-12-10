import { z } from "zod";

import {
  chargerConfigurationSchema,
} from "./chargerConfiguration.validator.js";

import { CHARGING_TYPES } from "../models/charger.model.js";

import { CONNECTOR_TYPES } from "../models/vehicle.model.js";

// Validate fixed charging equipment address
const chargerAddressSchema = z
  .object({
    addressLine1: z.string().trim().min(1).max(150),

    addressLine2: z.string().trim().max(150).optional(),

    city: z.string().trim().min(1).max(80),

    state: z.string().trim().min(1).max(80),

    postalCode: z
      .string()
      .regex(/^[1-9][0-9]{5}$/, "Enter a valid 6-digit Indian PIN code"),

    country: z.literal("India").optional(),
  })
  .strict();

// Validate supported charger connectors
const connectorSchema = z
  .array(z.enum(CONNECTOR_TYPES))
  .min(1)
  .max(CONNECTOR_TYPES.length)
  .refine((values) => new Set(values).size === values.length, {
    message: "Duplicate charging connectors are not allowed",
  });

// Validate charger draft information
export const createChargerSchema = z
  .object({
    name: z.string().trim().min(2).max(80),

    description: z.string().trim().max(500).optional(),

    chargingType: z.enum(CHARGING_TYPES),

    connectorTypes: connectorSchema,

    powerKW: z.number().finite().min(0.1).max(500),

    pricePerKWhPaise: z.number().int().min(1).max(10000),

    address: chargerAddressSchema,

    configuration: chargerConfigurationSchema.optional(),

    landmark: z.string().trim().max(150).optional(),

    accessInstructions: z.string().trim().max(500).optional(),

    confirmsSafeAccess: z.boolean().optional(),
  })
  .strict();

// Support partial charger draft updates
export const updateChargerSchema = createChargerSchema
  .partial()
  .refine((data) => Object.keys(data).length > 0, {
    message: "Provide at least one charger field to update",
  });

// Validate MongoDB charger identifiers
export const chargerIdSchema = z
  .string()
  .regex(/^[a-fA-F0-9]{24}$/, "Invalid charger ID");

// Validate the host-confirmed fixed charger location
export const confirmChargerLocationSchema = z
  .object({
    longitude: z.number().finite().min(-180).max(180),

    latitude: z.number().finite().min(-90).max(90),

    expectedUpdatedAt: z.string().datetime(),
  })
  .strict();
