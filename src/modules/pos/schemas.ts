import { z } from "zod";
import { decimal, requiredText } from "@/core/fields";

const money = decimal(2, "Escribe un importe válido, como 1500.50");

export const registerSchema = z.object({
  name: requiredText("Escribe un nombre", 60),
  warehouseId: z.string().min(1, "Elige un almacén"),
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

export const reasonSchema = z.object({ differenceReason: requiredText("Escribe el motivo", 300) });

export type RegisterValues = z.input<typeof registerSchema>;
export type RegisterInput = z.output<typeof registerSchema>;
export type OpenInput = z.output<typeof openSchema>;
export type CashMoveInput = z.output<typeof cashMoveSchema>;
