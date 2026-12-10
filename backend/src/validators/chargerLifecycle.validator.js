import { z } from "zod";

// Validate charger submission requests
export const submitChargerSchema = z
  .object({
    expectedUpdatedAt: z.string().datetime(),
  })
  .strict();

// Validate host-controlled availability states
export const updateChargerAvailabilitySchema = z
  .object({
    availabilityStatus: z.enum(["offline", "available", "maintenance"]),

    expectedUpdatedAt: z.string().datetime(),
  })
  .strict();
