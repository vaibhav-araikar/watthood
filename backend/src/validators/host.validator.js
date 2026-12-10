import { z } from "zod";

import {
  PROPERTY_TYPES,
  PROPERTY_AUTHORIZATION_TYPES,
} from "../models/host.model.js";

// Validate private host application address
const addressSchema = z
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

// Validate host declarations
const declarationSchema = z
  .object({
    hasPropertyPermission: z.boolean(),

    acceptsSafetyRequirements: z.boolean(),

    confirmsInformationAccuracy: z.boolean(),
  })
  .strict();

// Validate host application information
export const createHostSchema = z
  .object({
    displayName: z.string().trim().min(2).max(80),

    propertyType: z.enum(PROPERTY_TYPES),

    propertyAuthorization: z.enum(PROPERTY_AUTHORIZATION_TYPES),

    address: addressSchema,

    declarations: declarationSchema,
  })
  .strict();

// Validate partial host application updates
export const updateHostSchema = createHostSchema
  .partial()
  .refine((data) => Object.keys(data).length > 0, {
    message: "Provide at least one field to update",
  });

// Require all declarations before application submission
export const submitHostSchema = createHostSchema.superRefine(
  (data, context) => {
    for (const [field, value] of Object.entries(data.declarations)) {
      if (value !== true) {
        context.addIssue({
          code: "custom",

          path: ["declarations", field],

          message: "This declaration must be accepted",
        });
      }
    }
  },
);
