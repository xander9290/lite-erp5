"use server";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { action } from "@/core/action";
import { getContext } from "@/core/context";
import { UserError } from "@/core/errors";
import { can } from "@/core/permissions";
import { importProducts as runImport, type ImportResult } from "./import";
import { searchIngredients, searchProducts } from "./queries";
import { catalogSchema, IMPORT_LIMIT, productSchema } from "./schemas";
import * as service from "./service";

const id = z.string().nullable();

export const saveProduct = action(
  "product.write",
  z.object({ id, values: productSchema, confirmed: z.boolean() }),
  (ctx, { id, values, confirmed }) => service.saveProduct(ctx, id, values, confirmed),
);

export const saveCatalog = action(
  "catalog.write",
  z.object({ id, input: catalogSchema }),
  (ctx, { id, input }) => service.saveCatalog(ctx, id, input),
);

/** Lo marca quien vende, sin permiso para editar productos. */
export const setSoldOut = action(
  "pos.order",
  z.object({ id: z.string().min(1), branchId: z.string(), soldOut: z.boolean() }),
  (ctx, { id, branchId, soldOut }) => service.setSoldOut(ctx, id, branchId, soldOut),
);

const importSchema = z.object({
  rows: z
    .array(z.array(z.string().max(1000, "Hay una celda con más de 1,000 letras.")).max(100))
    .min(2, "El archivo no tiene productos.")
    .max(IMPORT_LIMIT + 1, "El archivo tiene demasiados productos."),
  save: z.boolean(),
});

/** Revisa un archivo de productos o, con `save`, lo guarda. */
export async function importProducts(
  input: z.input<typeof importSchema>,
): Promise<ImportResult | { error: string }> {
  const ctx = await getContext();
  if (!ctx) return { error: "Tu sesión terminó. Vuelve a entrar." };
  if (!can(ctx.permissions, "product.write")) return { error: "No tienes permiso." };
  const parsed = importSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  try {
    const result = await runImport(ctx, parsed.data.rows, parsed.data.save);
    if (result.saved) revalidatePath("/", "layout");
    return result;
  } catch (e) {
    if (e instanceof UserError) return { error: e.message };
    throw e;
  }
}

/** Para las recetas: bienes activos sin lote ni serie. */
export async function findIngredients(q: string) {
  const ctx = await getContext();
  if (!ctx || !can(ctx.permissions, "product.read")) return [];
  return searchIngredients(ctx, String(q).slice(0, 100));
}

/** Para campos de búsqueda: productos activos que coinciden. */
export async function findProducts(q: string) {
  const ctx = await getContext();
  if (!ctx || !can(ctx.permissions, "product.read")) return [];
  return searchProducts(ctx, String(q).slice(0, 100));
}
