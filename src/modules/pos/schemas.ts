import { z } from "zod";
import { decimal, requiredText } from "@/core/fields";

const money = decimal(2, "Escribe un importe válido, como 1500.50");

const device = z
  .string()
  .default("")
  .transform((id) => id || null);

export const registerSchema = z.object({
  name: requiredText("Escribe un nombre", 60),
  warehouseId: z.string().min(1, "Elige un almacén"),
  mode: z.enum(["STORE", "RESTAURANT"], "Elige el modo").default("STORE"),
  /** Vacía imprime desde el navegador. */
  printerId: device,
  hasDrawer: z.boolean().default(false),
  scaleId: device,
  active: z.boolean(),
});

export const openSchema = z.object({
  registerId: z.string().min(1, "Elige una caja"),
  openingCash: money,
});

export const cashMoveSchema = z.object({
  type: z.enum(["IN", "OUT"], "Elige el tipo"),
  amount: money.refine((a) => Number(a) > 0, "Escribe un importe mayor que cero"),
  reason: requiredText("Escribe el motivo", 300),
});

export const closeSchema = z.object({ countedCash: money });

export const drawerSchema = z.object({ reason: requiredText("Escribe el motivo", 300) });

/** Desde la sesión de quien no supervisa. */
export const authorizedDrawerSchema = drawerSchema.extend({
  supervisorId: z.string().min(1, "Elige quién autoriza"),
  key: z.string().min(1, "Escribe la clave"),
});

export const supervisorKeySchema = z.object({
  password: z.string().min(1, "Escribe tu contraseña"),
  key: z
    .string()
    .regex(/^\d{4,8}$/, "Usa de 4 a 8 números")
    .refine(
      (v) => !/^(\d)\1+$/.test(v) && !"01234567890 09876543210".includes(v),
      "Es muy fácil de adivinar: no uses números seguidos ni repetidos",
    ),
});

export const reasonSchema = z.object({ differenceReason: requiredText("Escribe el motivo", 300) });

export const tableSchema = z.object({
  name: requiredText("Escribe un nombre", 40),
  zone: z.string().trim().max(40),
  position: z
    .string()
    .trim()
    .regex(/^\d{0,4}$/, "Escribe un número de 0 a 9999")
    .transform(Number),
  active: z.boolean(),
});

export type TableValues = z.input<typeof tableSchema>;
export type TableInput = z.output<typeof tableSchema>;
export type RegisterValues = z.input<typeof registerSchema>;
type Devices = "printerId" | "hasDrawer" | "scaleId";
type RegisterOutput = z.output<typeof registerSchema>;
export type RegisterInput = Omit<RegisterOutput, Devices> & Partial<Pick<RegisterOutput, Devices>>;
export type SupervisorKeyInput = z.output<typeof supervisorKeySchema>;
export type OpenInput = z.output<typeof openSchema>;
export type CashMoveInput = z.output<typeof cashMoveSchema>;
