import { z } from "zod";
import { parsePhone } from "./phone";
import { STATES } from "./sat";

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

/** Teléfono opcional, guardado como "+523312345678"; vacío, como null. */
export const optionalPhone = z.string().transform((text, ctx) => {
  const phone = parsePhone(text);
  if ("value" in phone) return phone.value || null;
  ctx.addIssue({ code: "custom", message: phone.error });
  return z.NEVER;
});

const RFC = /^[A-ZÑ&]{3,4}\d{2}(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])[A-Z\d]{3}$/;

/** RFC opcional: vacío se guarda como null. */
export const optionalRfc = z
  .string()
  .trim()
  .toUpperCase()
  .refine((v) => !v || RFC.test(v), "El RFC no tiene un formato válido")
  .transform((v) => v || null);

/** Patrón para `satKey` con las claves de un catálogo. */
export const oneOf = (keys: object) => new RegExp(`^(${Object.keys(keys).join("|")})$`);

/** Clave de un catálogo del SAT; vacía se guarda como null. */
export const satKey = (pattern: RegExp, message: string) =>
  z
    .string()
    .trim()
    .toUpperCase()
    .refine((v) => !v || pattern.test(v), message)
    .transform((v) => v || null)
    .default(null);

/** Estado de México, por su nombre; vacío se guarda como null. */
export const optionalState = z
  .string()
  .refine((v) => !v || Object.values(STATES).includes(v), "Elige un estado de la lista")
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
