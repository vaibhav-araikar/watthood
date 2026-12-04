import { z } from "zod";

const MIN_PASSWORD_LENGTH = ["development", "test"].includes(
  process.env.NODE_ENV,
)
  ? 8
  : 15;

export const registerSchema = z.strictObject({
  name: z
    .string()
    .trim()
    .min(2, "Name must contain at least 2 characters")
    .max(80, "Name is too long"),

  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),

  phone: z
    .string()
    .trim()
    .regex(/^\+[1-9]\d{7,14}$/, "Enter a valid international mobile number"),

  password: z
    .string()
    .min(
      MIN_PASSWORD_LENGTH,
      `Password must contain at least ${MIN_PASSWORD_LENGTH} characters`,
    )
    .refine(
      (password) => Buffer.byteLength(password, "utf8") <= 72,
      "Password must not exceed 72 bytes",
    ),
});

// Validate login credentials
export const loginSchema = z.strictObject({
  identifier: z
    .string()
    .trim()
    .max(254)
    .refine(
      (value) =>
        z.email().safeParse(value).success || /^\+[1-9]\d{7,14}$/.test(value),

      "Enter a valid email or mobile number",
    )
    .transform((value) => value.toLowerCase()),

  password: z
    .string()
    .min(1, "Password is required")
    .refine(
      (password) => Buffer.byteLength(password, "utf8") <= 72,
      "Password must not exceed 72 bytes",
    ),
});
