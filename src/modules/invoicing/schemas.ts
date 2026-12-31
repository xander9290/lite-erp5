import { z } from "zod";
import { decimal, requiredText } from "@/core/fields";
import {
  CANCEL_REASONS,
  CFDI_USES,
  PAYMENT_FORMS,
  PERIODICITIES,
  type Periodicity,
} from "@/core/sat";
import { PAYMENT_METHODS } from "@/core/payment-methods";

export const STATUSES = {
  DRAFT: "Borrador",
  CONFIRMED: "Confirmada",
  CANCELLED: "Cancelada",
} as const;

export const SALE_INVOICE_KINDS = {
  SALE: "Factura",
  PAYMENT: "Complemento de pago",
  CREDIT: "Nota de crédito",
  GLOBAL: "Factura global",
} as const;

export const SALE_INVOICE_STATUSES = {
  PENDING: "Sin respuesta",
  REJECTED: "Rechazada",
  STAMPED: "Timbrada",
  CANCELLING: "Cancelación en proceso",
  CANCELLED: "Cancelada",
} as const;

const date = z.iso.date("Escribe una fecha válida");
const money = decimal(2, "Escribe un importe válido, como 1500.50");
const positive = money.refine((a) => Number(a) !== 0, "Escribe un importe mayor que cero");

export const invoiceSchema = z.object({
  receiptIds: z.array(z.string()).min(1, "Elige al menos una recepción").max(200),
  reference: requiredText("Escribe el folio de la factura", 60).transform((v) => v.toUpperCase()),
  uuid: z
    .string()
    .trim()
    .toUpperCase()
    .refine(
      (v) => !v || /^[0-9A-F]{8}(-[0-9A-F]{4}){3}-[0-9A-F]{12}$/.test(v),
      "El folio fiscal no tiene un formato válido",
    )
    .transform((v) => v || null),
  date,
  total: positive,
  differenceReason: z.string().trim().max(300),
  notes: z.string().trim().max(1000),
});

export const creditSchema = z.object({
  reference: z.string().trim().toUpperCase().max(60),
  date,
  reason: requiredText("Escribe el motivo", 300),
  amount: positive,
});

export const paymentSchema = z.object({
  date,
  method: z.enum(
    Object.keys(PAYMENT_METHODS) as (keyof typeof PAYMENT_METHODS)[],
    "Elige la forma de pago",
  ),
  reference: z.string().trim().max(120),
  /** Por id de factura, siempre positivo; en una con saldo a favor, cuánto se usa. */
  amounts: z.record(
    z.string(),
    z.union([z.literal(""), money], "Escribe un importe válido, como 1500.50"),
  ),
});

export const stampSchema = z.object({
  cfdiUse: z.string().refine((v) => Object.hasOwn(CFDI_USES, v), "Elige el uso de CFDI"),
  /** Vacía si la venta aún se debe: el SAT pide "por definir". */
  paymentForm: z
    .string()
    .refine((v) => !v || Object.hasOwn(PAYMENT_FORMS, v), "Elige la forma de pago"),
});

const paymentForm = z
  .string()
  .refine((v) => Object.hasOwn(PAYMENT_FORMS, v), "Elige la forma de pago");

/** Complementos y notas de crédito: el uso de CFDI lo fija el SAT. */
export const paymentFormSchema = z.object({ paymentForm });

export const periodSchema = z.object({
  periodicity: z.enum(Object.keys(PERIODICITIES) as Periodicity[], "Elige el periodo"),
  day: date,
});

export const globalSchema = periodSchema.extend({
  paymentForm,
  /** Total que vio el usuario, para no timbrar otras ventas. */
  expected: z.string(),
});

export const cancelSchema = z.object({
  cancelReason: z.string().refine((v) => Object.hasOwn(CANCEL_REASONS, v), "Elige el motivo"),
  cancelNote: requiredText("Escribe qué pasó", 300),
});

export type StampInput = z.output<typeof stampSchema>;
export type GlobalInput = z.output<typeof globalSchema>;
export type CancelInput = z.output<typeof cancelSchema>;
export type InvoiceValues = z.input<typeof invoiceSchema>;
export type InvoiceInput = z.output<typeof invoiceSchema>;
export type CreditInput = z.output<typeof creditSchema>;
export type PaymentValues = z.input<typeof paymentSchema>;
export type PaymentInput = z.output<typeof paymentSchema>;
