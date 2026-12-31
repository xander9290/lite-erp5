import { z } from "zod";
import { decimal, requiredText } from "@/core/fields";

export const warehouseSchema = z.object({
  name: requiredText("Escribe un nombre", 60),
  branchId: z.string().min(1, "Elige una sucursal"),
  allowNegative: z.boolean(),
  active: z.boolean(),
});

/** La clave es la URL y el valor del filtro. */
export const DOCUMENT_TYPES = {
  entrada: { type: "IN", label: "Entrada", folio: "ENT-" },
  salida: { type: "OUT", label: "Salida", folio: "SAL-" },
  traspaso: { type: "TRANSFER", label: "Traspaso", folio: "TRA-" },
  ajuste: { type: "ADJUST", label: "Ajuste", folio: "AJU-" },
} as const;

export const STATUSES = {
  DRAFT: "Borrador",
  CONFIRMED: "Confirmado",
  CANCELLED: "Cancelado",
} as const;

export const typeInfo = (type: DocumentValues["type"]) =>
  Object.values(DOCUMENT_TYPES).find((t) => t.type === type)!;

const quantity = decimal(4, "Escribe una cantidad válida, como 5 o 2.5");

const lineSchema = z.object({
  productId: z.string().min(1, "Elige un producto"),
  /** Solo para mostrar el producto elegido. */
  productLabel: z.string(),
  quantity,
  lotCode: z.string().trim().toUpperCase().max(60),
  expiresAt: z.union([z.literal(""), z.iso.date()], "Escribe una fecha válida"),
  /** Vacío toma el costo promedio. */
  unitCost: z.union(
    [z.literal(""), decimal(6, "Escribe un costo válido")],
    "Escribe un costo válido",
  ),
});

export const documentSchema = z
  .object({
    type: z.enum(["IN", "OUT", "TRANSFER", "ADJUST"]),
    warehouseId: z.string().min(1, "Elige un almacén"),
    toWarehouseId: z.string(),
    reason: z.string().trim().max(300),
    lines: z.array(lineSchema).min(1, "Agrega al menos un producto").max(500),
  })
  .superRefine((d, ctx) => {
    const issue = (path: (string | number)[], message: string) =>
      ctx.addIssue({ code: "custom", path, message });
    if (d.type === "TRANSFER") {
      if (!d.toWarehouseId) issue(["toWarehouseId"], "Elige el almacén que recibe");
      else if (d.toWarehouseId === d.warehouseId)
        issue(["toWarehouseId"], "Elige un almacén distinto al de origen");
    } else if (!d.reason) issue(["reason"], "Escribe el motivo");

    const counted = new Set<string>();
    d.lines.forEach((l, i) => {
      if (d.type !== "ADJUST") {
        if (Number(l.quantity) === 0)
          issue(["lines", i, "quantity"], "Escribe una cantidad mayor que cero");
        return;
      }
      // Contar dos veces lo mismo dejaría en duda cuál vale.
      const key = JSON.stringify([l.productId, l.lotCode]);
      if (l.productId && counted.has(key))
        issue(["lines", i, "productId"], "Ya está en otra línea");
      counted.add(key);
    });
  });

export const minimumsSchema = z.object({
  /** Por id de almacén; vacío quita el mínimo. */
  minimums: z.record(z.string(), z.union([z.literal(""), quantity], "Escribe una cantidad válida")),
});

export type WarehouseValues = z.input<typeof warehouseSchema>;
export type DocumentValues = z.input<typeof documentSchema>;
export type DocumentInput = z.output<typeof documentSchema>;
export type MinimumsValues = z.input<typeof minimumsSchema>;
