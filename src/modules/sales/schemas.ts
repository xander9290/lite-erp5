import { z } from "zod";
import { paymentMethods } from "@/core/payment-methods";
import { decimal } from "@/core/fields";
import { CFDI_USES } from "@/core/sat";

export const STATUSES = {
  DRAFT: "Borrador",
  CONFIRMED: "Confirmada",
  CANCELLED: "Cancelada",
} as const;

const quantity = decimal(4, "Escribe una cantidad válida, como 5 o 2.5");
const date = z.iso.date("Escribe una fecha válida");
const optionalDecimal = (places: number, message: string) =>
  z.union([z.literal(""), decimal(places, message)], message);

const lineSchema = z
  .object({
    productId: z.string().min(1, "Elige un producto"),
    /** Solo para mostrar el producto elegido. */
    productLabel: z.string(),
    quantity: quantity.refine((q) => Number(q) !== 0, "Escribe una cantidad mayor que cero"),
    /** "base", "manual" o el id de una lista. */
    source: z.string().min(1, "Elige un precio"),
    /** Solo cuenta si `source` es "manual"; los demás los calcula el servidor. */
    unitPrice: optionalDecimal(4, "Escribe un precio válido"),
    discount: optionalDecimal(2, "Escribe un porcentaje válido")
      .refine((d) => Number(d) <= 100, "No puede pasar de 100")
      .transform((d) => d || "0"),
    lotCode: z.string().trim().toUpperCase().max(60),
  })
  .refine((l) => l.source !== "manual" || l.unitPrice, {
    message: "Escribe el precio",
    path: ["unitPrice"],
  });

export const saleSchema = z.object({
  customerId: z.string().min(1, "Elige un cliente"),
  customerLabel: z.string(),
  warehouseId: z.string().min(1, "Elige un almacén"),
  salespersonId: z.string().min(1, "Elige quién es el vendedor"),
  attendedById: z.string().min(1, "Elige quién atendió"),
  date,
  cfdiUse: z
    .string()
    .refine((v) => !v || Object.hasOwn(CFDI_USES, v), "Elige un uso de la lista")
    .transform((v) => v || null),
  shippingMethodId: z.string().transform((v) => v || null),
  /** Solo cuenta si la forma de envío es logística. */
  deliveryAddressId: z.string().transform((v) => v || null),
  notes: z.string().trim().max(1000),
  lines: z.array(lineSchema).min(1, "Agrega al menos un producto").max(500),
});

export const paymentSchema = z.object({
  amount: decimal(2, "Escribe un importe válido, como 1500.50").refine(
    (a) => Number(a) !== 0,
    "Escribe un importe mayor que cero",
  ),
  date,
  method: z.enum(paymentMethods, "Elige la forma de pago"),
  reference: z.string().trim().max(120),
});

const money = decimal(2, "Escribe un importe válido, como 1500.50");

/** Un cobro repartido entre varias ventas del mismo cliente. */
export const collectSchema = paymentSchema.extend({
  /** Por id de venta. */
  amounts: z.record(
    z.string(),
    z.union([z.literal(""), money], "Escribe un importe válido, como 1500.50"),
  ),
});

export const returnSchema = z.object({
  warehouseId: z.string().min(1, "Elige un almacén"),
  /** Vacía entra a la habitual de cada producto. */
  locationId: z.string().default(""),
  reason: z.string().trim().min(1, "Escribe el motivo").max(300),
  /** Por id de línea; vacío o cero no se devuelve. */
  quantities: z.record(
    z.string(),
    z.union([z.literal(""), quantity], "Escribe una cantidad válida"),
  ),
});

export type SaleValues = z.input<typeof saleSchema>;
export type SaleInput = z.output<typeof saleSchema>;
export type PaymentValues = z.input<typeof paymentSchema>;
export type PaymentInput = z.output<typeof paymentSchema>;
export type CollectValues = z.input<typeof collectSchema>;
export type CollectInput = z.output<typeof collectSchema>;
export type ReturnValues = z.input<typeof returnSchema>;
