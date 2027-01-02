import { z } from "zod";
import { BUTTON_COLORS, type ButtonColor } from "@/core/menu";
import { SHIPPING_TYPES, type ShippingType } from "@/core/shipping";
import { customValues, decimal, optionalText, requiredText, satKey } from "@/core/fields";

const position = z
  .string()
  .trim()
  .regex(/^\d{0,3}$/, "Escribe un número de 0 a 999")
  .transform(Number)
  .default(0);

const ingredientQuantity = decimal(4, "Escribe una cantidad válida, como 0.150").refine(
  (v) => Number(v) > 0,
  "Debe ser mayor que cero",
);

export const unitSchema = z.object({
  name: requiredText("Escribe un nombre", 60),
  symbol: requiredText("Escribe un símbolo", 10),
  satCode: satKey(/^[A-Z0-9]{2,3}$/, "Son 2 o 3 letras o números, como H87"),
  allowsDecimals: z.boolean(),
  active: z.boolean(),
});

export const categorySchema = z.object({
  name: requiredText("Escribe un nombre", 60).refine(
    (v) => !v.includes("/"),
    "No uses diagonales: separan los niveles",
  ),
  parentId: z
    .string()
    .transform((v) => v || null)
    .default(null),
  color: z
    .enum(["", ...Object.keys(BUTTON_COLORS)] as ["", ButtonColor], "Elige un color")
    .transform((v) => v || null)
    .default(null),
  position,
  hasButton: z.boolean().default(true),
  prepared: z.boolean().default(true),
  areaId: z
    .string()
    .transform((v) => v || null)
    .default(null),
  active: z.boolean(),
});

export const prepAreaSchema = z.object({
  name: requiredText("Escribe un nombre", 30),
  position,
  active: z.boolean(),
});

export const modifierGroupSchema = z
  .object({
    name: requiredText("Escribe un nombre", 60),
    minimum: z
      .string()
      .trim()
      .regex(/^\d{0,2}$/, "Escribe un número de 0 a 99")
      .transform(Number),
    maximum: z
      .string()
      .trim()
      .regex(/^\d{0,2}$/, "Escribe un número de 1 a 99")
      .refine((v) => v === "" || Number(v) > 0, "Debe ser mayor que cero")
      .transform((v) => (v ? Number(v) : null)),
    modifiers: z
      .array(
        z
          .object({
            id: z.string(),
            name: requiredText("Escribe un nombre", 60),
            price: z
              .union([z.literal(""), decimal(2, "Escribe un costo válido, como 15")])
              .transform((v) => v || "0"),
            /** Vacío no gasta nada. */
            ingredientId: z
              .string()
              .transform((v) => v || null)
              .default(null),
            ingredientLabel: z.string().default(""),
            quantity: z
              .union([z.literal(""), ingredientQuantity], "Escribe una cantidad válida, como 0.030")
              .transform((v) => v || null)
              .default(null),
          })
          .refine((m) => !m.ingredientId || m.quantity, {
            message: "Escribe cuánto gasta",
            path: ["quantity"],
          }),
      )
      .min(1, "Agrega al menos uno")
      .max(50),
    active: z.boolean(),
  })
  .refine((g) => g.maximum === null || g.maximum >= g.minimum, {
    message: "No puede ser menor que el mínimo",
    path: ["maximum"],
  })
  .refine((g) => g.modifiers.length >= g.minimum, {
    message: "El mínimo pasa de los que hay",
    path: ["minimum"],
  });

export const taxSchema = z
  .object({
    name: requiredText("Escribe un nombre", 60),
    rate: decimal(4, "Escribe una tasa de 0 a 100, como 16 o 10.6667").refine(
      (v) => Number(v) <= 100,
      "La tasa no puede pasar de 100",
    ),
    kind: z.enum(["TRANSFER", "WITHHOLDING"], "Elige un tipo"),
    satTax: z
      .enum(["", "ISR", "IVA", "IEPS", "IVA_EXEMPT"])
      .transform((v) => v || null)
      .default(null),
    isDefault: z.boolean(),
    active: z.boolean(),
  })
  .refine((t) => t.satTax !== "IVA_EXEMPT" || (Number(t.rate) === 0 && t.kind === "TRANSFER"), {
    message: "El IVA exento es un traslado con tasa 0",
    path: ["satTax"],
  });

export const paymentTermSchema = z.object({
  name: requiredText("Escribe un nombre", 60),
  days: z
    .string()
    .trim()
    .regex(/^\d{1,3}$/, "Escribe los días, de 0 a 999")
    .transform(Number),
  active: z.boolean(),
});

export const shippingMethodSchema = z.object({
  name: requiredText("Escribe un nombre", 60),
  type: z.enum(Object.keys(SHIPPING_TYPES) as ShippingType[], "Elige un tipo"),
  active: z.boolean(),
});

/** Los catálogos sencillos comparten pantallas; la clave es su URL y `entity`, su nombre en auditoría. */
export const CATALOGS = {
  unidades: { title: "Unidades", create: "Nueva unidad", entity: "unit" },
  categorias: { title: "Categorías", create: "Nueva categoría", entity: "category" },
  modificadores: { title: "Modificadores", create: "Nuevo grupo", entity: "modifierGroup" },
  areas: { title: "Áreas de preparación", create: "Nueva área", entity: "prepArea" },
  impuestos: { title: "Impuestos", create: "Nuevo impuesto", entity: "tax" },
  plazos: { title: "Plazos de pago", create: "Nuevo plazo", entity: "paymentTerm" },
  envios: { title: "Formas de envío", create: "Nueva forma de envío", entity: "shippingMethod" },
} as const;

export type CatalogKind = keyof typeof CATALOGS;

export const isCatalog = (kind: string): kind is CatalogKind => Object.hasOwn(CATALOGS, kind);

export const catalogSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("unidades"), values: unitSchema }),
  z.object({ kind: z.literal("categorias"), values: categorySchema }),
  z.object({ kind: z.literal("modificadores"), values: modifierGroupSchema }),
  z.object({ kind: z.literal("areas"), values: prepAreaSchema }),
  z.object({ kind: z.literal("impuestos"), values: taxSchema }),
  z.object({ kind: z.literal("plazos"), values: paymentTermSchema }),
  z.object({ kind: z.literal("envios"), values: shippingMethodSchema }),
]);

export const productSchema = z
  .object({
    name: requiredText("Escribe un nombre", 200),
    type: z.enum(["GOOD", "SERVICE"], "Elige un tipo"),
    sku: z.string().trim().toUpperCase().max(40),
    barcode: optionalText(40),
    satCode: satKey(/^\d{8}$/, "Son 8 dígitos, como 31162800"),
    tracking: z.enum(["NONE", "LOT", "SERIAL"], "Elige un seguimiento").default("NONE"),
    weightKg: z
      .union([z.literal(""), decimal(4, "Escribe los kilos, como 1.5")])
      .refine((v) => !v || (Number(v) > 0 && Number(v) < 1e8), "Escribe los kilos, como 1.5")
      .transform((v) => v || null)
      .default(null),
    specialCargo: z.boolean().default(false),
    maybeHazardous: z.boolean().default(false),
    unitId: z.string().min(1, "Elige una unidad"),
    categoryId: z.string().transform((v) => v || null),
    isSold: z.boolean(),
    isPurchased: z.boolean(),
    price: decimal(4, "Escribe un precio válido, como 1500.50"),
    /** Equivalencias para comprar. */
    units: z
      .array(
        z.object({
          name: requiredText("Escribe un nombre", 60),
          factor: decimal(4, "Escribe cuántas unidades contiene").refine(
            (f) => Number(f) > 0,
            "Debe ser mayor que cero",
          ),
        }),
      )
      .max(20)
      .refine(
        (units) => new Set(units.map((u) => u.name.toLowerCase())).size === units.length,
        "Hay nombres repetidos",
      )
      .default([]),
    taxIds: z.array(z.string()).max(20),
    /** Cuánto sale de una tanda, si es un bien con receta. */
    recipeYield: ingredientQuantity.default("1"),
    /** Lo que gasta una unidad de un platillo, o una tanda de un bien que se prepara. */
    ingredients: z
      .array(
        z.object({
          ingredientId: z.string().min(1, "Elige un ingrediente"),
          /** Solo para mostrar el elegido. */
          ingredientLabel: z.string().default(""),
          quantity: ingredientQuantity,
        }),
      )
      .max(100)
      .superRefine((rows, ctx) =>
        rows.forEach(({ ingredientId }, i) => {
          if (rows.findIndex((r) => r.ingredientId === ingredientId) < i)
            ctx.addIssue({
              code: "custom",
              path: [i, "ingredientId"],
              message: "Ya está en otra línea",
            });
        }),
      )
      .default([]),
    position,
    hasButton: z.boolean().default(true),
    /** En el orden en que se preguntan. */
    modifierGroupIds: z.array(z.string()).max(20).default([]),
    custom: customValues,
    active: z.boolean(),
  })
  // Un preparado puede no venderse ni comprarse.
  .refine((p) => p.isSold || p.isPurchased || p.ingredients.length, {
    message: "Marca se vende, se compra o ambos",
    path: ["isSold"],
  })
  .refine((p) => !p.ingredients.length || p.tracking === "NONE", {
    message: "Con receta no lleva lotes ni series",
    path: ["tracking"],
  })
  .refine((p) => p.type === "GOOD" || p.tracking === "NONE", {
    message: "Un servicio no lleva lotes ni series",
    path: ["tracking"],
  });

/** Lo más que se importa de una vez: se guardan en una sola transacción. */
export const IMPORT_LIMIT = 1000;

export type CatalogInput = z.output<typeof catalogSchema>;
export type CatalogValues = z.input<typeof catalogSchema>;
export type ProductValues = z.input<typeof productSchema>;
export type ProductInput = z.output<typeof productSchema>;
