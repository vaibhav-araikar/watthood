import { z } from "zod";

// Validate profile update request
export const updateProfileSchema = z.strictObject({
  name: z
    .string()
    .trim()
    .min(2, "Name must contain at least 2 characters")
    .max(80, "Name must not exceed 80 characters"),
});
