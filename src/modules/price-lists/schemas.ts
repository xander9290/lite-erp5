import { z } from "zod";
import { decimal, requiredText } from "@/core/fields";

export const priceListSchema = z.object({
  name: requiredText("Escribe un nombre", 60),
  discount: decimal(4, "Escribe un porcentaje de 0 a 100, como 5 o 7.5").refine(
    (v) => Number(v) <= 100,
    "El descuento no puede pasar de 100",
  ),
  active: z.boolean(),
  /** A qué lista pasan los clientes cuando esta se archiva. */
  replacementId: z.string().transform((v) => v || null),
});

const positive = (message: string) =>
  decimal(4, message).refine((v) => !/^0+(\.0+)?$/.test(v), message);

const tiers = z
  .array(
    z.object({
      minQuantity: positive("Escribe una cantidad mayor que cero"),
      price: positive("Escribe un precio mayor que cero"),
    }),
  )
  .max(20)
  .refine(
    (rows) => {
      // Las cantidades inválidas ya tienen su propio mensaje.
      const quantities = rows.map((r) => Number(r.minQuantity)).filter((n) => n > 0);
      return new Set(quantities).size === quantities.length;
    },
    { message: "Hay cantidades repetidas" },
  );

export const productTiersSchema = z.object({
  productId: z.string().min(1, "Elige un producto"),
  tiers,
});

export const percentSchema = z
  .string()
  .trim()
  .regex(/^-?\d{1,3}(\.\d{1,4})?$/, "Escribe un porcentaje, como 5 o -3.5")
  .refine((v) => Number(v) > -100 && Number(v) !== 0, "Debe ser mayor que -100 y distinto de cero");

export type PriceListValues = z.input<typeof priceListSchema>;
export type PriceListInput = z.output<typeof priceListSchema>;
export type ProductTiersValues = z.input<typeof productTiersSchema>;
export type ProductTiersInput = z.output<typeof productTiersSchema>;
