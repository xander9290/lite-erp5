import { z } from "zod";
import { decimal, requiredText } from "@/core/fields";

const locationSchema = z.object({
  /** Vacío si es nueva. */
  id: z.string(),
  code: requiredText("Escribe un código, como A-01-03", 30).transform((v) => v.toUpperCase()),
  description: z.string().trim().max(100, "Máximo 100 letras"),
  active: z.boolean(),
});

/** Una ubicación desde su propia pantalla; el id va aparte. */
export const singleLocationSchema = locationSchema
  .omit({ id: true })
  .extend({ warehouseId: z.string().min(1, "Elige un almacén") });

export const MAX_LOCATIONS = 1000;

export const warehouseSchema = z.object({
  name: requiredText("Escribe un nombre", 60),
  branchId: z.string().min(1, "Elige una sucursal"),
  allowNegative: z.boolean(),
  /** Etapas para surtir una venta. */
  pickSteps: z.enum(["1", "2", "3", "4"], "Elige cómo se surte").transform(Number),
  /** Lleva la existencia por ubicación. */
  usesLocations: z.boolean(),
  locations: z
    .array(locationSchema)
    .max(MAX_LOCATIONS, `Máximo ${MAX_LOCATIONS} ubicaciones`)
    .superRefine((rows, ctx) => {
      const seen = new Set<string>();
      rows.forEach(({ code }, i) => {
        if (code && seen.has(code))
          ctx.addIssue({ code: "custom", path: [i, "code"], message: "Ya está en otra línea" });
        seen.add(code);
      });
    }),
  active: z.boolean(),
});

/** La clave es la URL y el valor del filtro. */
export const DOCUMENT_TYPES = {
  entrada: { type: "IN", label: "Entrada", folio: "ENT/" },
  salida: { type: "OUT", label: "Salida", folio: "SAL/" },
  traspaso: { type: "TRANSFER", label: "Traspaso", folio: "TRA/" },
  ajuste: { type: "ADJUST", label: "Ajuste", folio: "AJU/" },
  preparacion: { type: "PREPARE", label: "Preparación", folio: "PRE/" },
} as const;

export const STATUSES = {
  DRAFT: "Borrador",
  SENT: "En tránsito",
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
  /** De dónde sale o, si no es traspaso, dónde se mueve. */
  locationId: z.string(),
  /** Solo en traspasos. */
  toLocationId: z.string(),
});

export const documentSchema = z
  .object({
    type: z.enum(["IN", "OUT", "TRANSFER", "ADJUST", "PREPARE"]),
    warehouseId: z.string().min(1, "Elige un almacén"),
    toWarehouseId: z.string(),
    reason: z.string().trim().max(300),
    lines: z.array(lineSchema).min(1, "Agrega al menos un producto").max(500),
  })
  .superRefine((d, ctx) => {
    const issue = (path: (string | number)[], message: string) =>
      ctx.addIssue({ code: "custom", path, message });
    // Tiene su propia pantalla, que sigue la receta.
    if (d.type === "PREPARE") issue(["type"], "Usa Preparar");
    if (d.type === "TRANSFER") {
      if (!d.toWarehouseId) issue(["toWarehouseId"], "Elige el almacén que recibe");
      else if (d.toWarehouseId === d.warehouseId) {
        // Dentro de un almacén solo se puede cambiar de ubicación.
        if (d.lines.every((l) => !l.locationId && !l.toLocationId))
          issue(["toWarehouseId"], "Elige un almacén distinto al de origen, u otra ubicación");
        else
          d.lines.forEach((l, i) => {
            if (l.locationId === l.toLocationId)
              issue(["lines", i, "toLocationId"], "Elige una ubicación distinta");
          });
      }
    } else if (!d.reason) issue(["reason"], "Escribe el motivo");

    const counted = new Set<string>();
    d.lines.forEach((l, i) => {
      if (d.type !== "ADJUST") {
        if (Number(l.quantity) === 0)
          issue(["lines", i, "quantity"], "Escribe una cantidad mayor que cero");
        return;
      }
      // Contar dos veces lo mismo dejaría en duda cuál vale.
      const key = JSON.stringify([l.productId, l.lotCode, l.locationId]);
      if (l.productId && counted.has(key))
        issue(["lines", i, "productId"], "Ya está en otra línea");
      counted.add(key);
    });
  });

const more = quantity.refine((v) => Number(v) > 0, "Escribe una cantidad mayor que cero");

/** Hacer un bien con su receta. */
export const prepareSchema = z.object({
  productId: z.string().min(1, "Elige qué se preparó"),
  warehouseId: z.string().min(1, "Elige un almacén"),
  batches: more,
  /** Lo que de verdad salió; vacío es lo que rinde la receta. */
  quantity: z.union([z.literal(""), more], "Escribe una cantidad mayor que cero"),
  notes: z.string().trim().max(300),
});

export const minimumsSchema = z.object({
  /** Por id de almacén; vacío quita el mínimo. */
  minimums: z.record(z.string(), z.union([z.literal(""), quantity], "Escribe una cantidad válida")),
  /** Ubicación habitual por id de almacén; vacía si no tiene. */
  locations: z.record(z.string(), z.string()),
});

/** Cambiar piezas de ubicación dentro de un almacén; vacía es "Sin ubicación". */
export const relocateSchema = z.object({
  productId: z.string().min(1),
  warehouseId: z.string().min(1),
  locationId: z.string(),
  lotCode: z.string(),
  toLocationId: z.string(),
  quantity: quantity.refine((v) => Number(v) > 0, "Escribe una cantidad mayor que cero"),
});

/** Lo que llegó de un traspaso; cada línea es un producto y lote (`lineKey`). */
export const receiveSchema = z.object({
  lines: z
    .array(
      z.object({
        key: z.string().min(1, "Elige un producto"),
        quantity: quantity.refine((v) => Number(v) > 0, "Escribe una cantidad mayor que cero"),
        /** Vacía es "Sin ubicación". */
        locationId: z.string(),
      }),
    )
    .min(1, "Agrega al menos un producto")
    .max(1000),
});

export type PrepareInput = z.output<typeof prepareSchema>;
export type WarehouseValues = z.input<typeof warehouseSchema>;
export type WarehouseInput = z.output<typeof warehouseSchema>;
export type LocationValues = z.input<typeof singleLocationSchema>;
export type LocationInput = z.output<typeof singleLocationSchema>;
export type DocumentValues = z.input<typeof documentSchema>;
export type DocumentInput = z.output<typeof documentSchema>;
export type RelocateValues = z.input<typeof relocateSchema>;
export type RelocateInput = z.output<typeof relocateSchema>;
export type ReceiveValues = z.input<typeof receiveSchema>;
export type ReceiveInput = z.output<typeof receiveSchema>;
export type MinimumsInput = z.output<typeof minimumsSchema>;
