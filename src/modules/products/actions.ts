"use server";
import { z } from "zod";
import { action } from "@/core/action";
import { getContext } from "@/core/context";
import { can } from "@/core/permissions";
import { searchProducts } from "./queries";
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

/** Para campos de búsqueda: productos activos que coinciden. */
export async function findProducts(q: string) {
  const ctx = await getContext();
  if (!ctx || !can(ctx.permissions, "product.read")) return [];
  return searchProducts(ctx, String(q).slice(0, 100));
}
