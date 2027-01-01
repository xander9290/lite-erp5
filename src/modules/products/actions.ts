"use server";
import { z } from "zod";
import { action } from "@/core/action";
import { getContext } from "@/core/context";
import { can } from "@/core/permissions";
import { searchIngredients, searchProducts } from "./queries";
import { catalogSchema, productSchema } from "./schemas";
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
