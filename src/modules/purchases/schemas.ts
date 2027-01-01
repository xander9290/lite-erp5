import { z } from "zod";
import { decimal } from "@/core/fields";

export const STATUSES = {
  DRAFT: "Borrador",
  CONFIRMED: "Confirmada",
  CANCELLED: "Cancelada",
} as const;

const quantity = decimal(4, "Escribe una cantidad válida, como 5 o 2.5");
const positive = quantity.refine((q) => Number(q) !== 0, "Escribe una cantidad mayor que cero");
const optionalDate = z.union([z.literal(""), z.iso.date()], "Escribe una fecha válida");
const optionalDecimal = (places: number, message: string) =>
  z.union([z.literal(""), decimal(places, message)], message);

export const purchaseSchema = z.object({
  supplierId: z.string().min(1, "Elige un proveedor"),
  supplierLabel: z.string(),
  buyerId: z.string().min(1, "Elige quién compra"),
  warehouseId: z.string().min(1, "Elige un almacén"),
  date: z.iso.date("Escribe una fecha válida"),
  expectedDate: optionalDate,
  notes: z.string().trim().max(1000),
  lines: z
    .array(
      z.object({
        productId: z.string().min(1, "Elige un producto"),
        /** Solo para mostrar el producto elegido. */
        productLabel: z.string(),
        /** Vacío es la unidad propia del producto. */
        unitName: z.string(),
        quantity: positive,
        unitCost: decimal(4, "Escribe un costo válido"),
        discount: optionalDecimal(2, "Escribe un porcentaje válido")
          .refine((d) => Number(d) <= 100, "No puede pasar de 100")
          .transform((d) => d || "0"),
      }),
    )
    .min(1, "Agrega al menos un producto")
    .max(500),
});

export const receiptSchema = z.object({
  receivedById: z.string().min(1, "Elige quién recibió"),
  warehouseId: z.string().min(1, "Elige un almacén"),
  reference: z.string().trim().max(120),
  lines: z
    .array(
      z.object({
        purchaseLineId: z.string().min(1, "Elige un producto"),
        /** En la unidad del producto. */
        quantity: positive,
        /** Un lote, o las series separadas por comas o renglones. */
        lotCode: z.string().trim().toUpperCase().max(20_000),
        expiresAt: optionalDate,
        /** Neto por unidad de compra; vacío toma el de la compra. */
        unitCost: optionalDecimal(4, "Escribe un costo válido"),
        /** Vacía entra sin ubicación. */
        locationId: z.string().default(""),
      }),
    )
    .min(1, "Agrega al menos un producto")
    .max(500),
});

export const returnSchema = z.object({
  warehouseId: z.string().min(1, "Elige un almacén"),
  /** Vacía se toma en el orden del almacén. */
  locationId: z.string().default(""),
  reason: z.string().trim().min(1, "Escribe el motivo").max(300),
  /** Por id de línea recibida; vacío o cero no se devuelve. */
  quantities: z.record(
    z.string(),
    z.union([z.literal(""), quantity], "Escribe una cantidad válida"),
  ),
});

export type PurchaseValues = z.input<typeof purchaseSchema>;
export type PurchaseInput = z.output<typeof purchaseSchema>;
export type ReceiptValues = z.input<typeof receiptSchema>;
export type ReceiptInput = z.output<typeof receiptSchema>;
export type ReturnValues = z.input<typeof returnSchema>;
