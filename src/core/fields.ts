import { z } from "zod";

export const requiredText = (message: string, max = 120) =>
  z.string().trim().min(1, message).max(max);

/** Texto opcional: vacío se guarda como null. */
export const optionalText = (max = 120) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => v || null);

export const optionalEmail = z
  .union([z.literal(""), z.email("Correo no válido")], "Correo no válido")
  .transform((v) => v.toLowerCase() || null);

/** Clave de un catálogo del SAT; vacía se guarda como null. */
export const satKey = (pattern: RegExp, message: string) =>
  z
    .string()
    .trim()
    .toUpperCase()
    .refine((v) => !v || pattern.test(v), message)
    .transform((v) => v || null)
    .default(null);

/** Valores de campos personalizados; se validan en `resolveCustom`. */
export const customValues = z.record(z.string(), z.union([z.string(), z.boolean()])).default({});

/** Número no negativo con hasta `places` decimales. Sigue como texto para no perder precisión. */
export const decimal = (places: number, message: string) =>
  z
    .string()
    .trim()
    .regex(new RegExp(`^\\d{1,14}(\\.\\d{1,${places}})?$`), message);
