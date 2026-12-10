import { z } from "zod";

// Supported energy metering methods
export const METERING_TYPES = [
  "integrated",
  "dedicated_external",
  "not_configured",
];

// Validate charging equipment information
const equipmentSchema = z
  .object({
    manufacturer: z.string().trim().min(1).max(80),

    model: z.string().trim().min(1).max(80),
  })
  .strict();

// Validate energy metering information
const meteringSchema = z
  .object({
    type: z.enum(METERING_TYPES),
  })
  .strict();

// Record host safety declarations
const safetySchema = z
  .object({
    acceptsElectricalSafetyRequirements: z.boolean(),

    confirmsEquipmentCondition: z.boolean(),

    agreesToProvideEvidence: z.boolean(),
  })
  .strict();

// Validate individual operating time slots
const operatingSlotSchema = z
  .object({
    day: z.number().int().min(1).max(7),

    opensAt: z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/),

    closesAt: z.string().regex(/^(([01][0-9]|2[0-3]):[0-5][0-9]|24:00)$/),
  })
  .strict()
  .refine((slot) => slot.opensAt < slot.closesAt, {
    path: ["closesAt"],

    message: "Closing time must be after opening time",
  });

// Validate weekly operating hours
const operatingHoursSchema = z
  .array(operatingSlotSchema)
  .max(28)
  .superRefine((slots, context) => {
    // Check overlapping slots for each weekday
    for (let day = 1; day <= 7; day++) {
      const dailySlots = slots
        .filter((slot) => slot.day === day)
        .sort((a, b) => a.opensAt.localeCompare(b.opensAt));

      for (let i = 1; i < dailySlots.length; i++) {
        if (dailySlots[i].opensAt < dailySlots[i - 1].closesAt) {
          context.addIssue({
            code: "custom",

            message: `Operating hours overlap on day ${day}`,
          });
        }
      }
    }
  });

// Validate complete charger configuration
export const chargerConfigurationSchema = z
  .object({
    equipment: equipmentSchema,

    metering: meteringSchema,

    safety: safetySchema,

    timeZone: z.literal("Asia/Kolkata"),

    operatingHours: operatingHoursSchema,
  })
  .strict();
