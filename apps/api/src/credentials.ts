import { z } from 'zod';

export const emailSchema = z
  .string()
  .email()
  .max(254)
  .transform((value) => value.toLowerCase());
export const passwordSchema = z
  .string()
  .min(10)
  .max(72)
  .refine((value) => Buffer.byteLength(value) <= 72, 'Password exceeds 72 UTF-8 bytes.');
export const credentials = z.object({ email: emailSchema, password: passwordSchema });
