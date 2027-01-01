"use server";
import { z } from "zod";
import { action } from "@/core/action";
import { getContext } from "@/core/context";
import { can } from "@/core/permissions";
import { searchGoods } from "./queries";
import {
  documentSchema,
  minimumsSchema,
  prepareSchema,
  receiveSchema,
  relocateSchema,
  singleLocationSchema,
  warehouseSchema,
} from "./schemas";
import * as service from "./service";

const id = z.string().min(1);
const confirmed = z.boolean();

export const saveWarehouse = action(
  "warehouse.write",
  z.object({ id: id.nullable(), values: warehouseSchema }),
  (ctx, { id, values }) => service.saveWarehouse(ctx, id, values),
);

export const saveLocation = action(
  "warehouse.write",
  z.object({ id: id.nullable(), values: singleLocationSchema }),
  (ctx, { id, values }) => service.saveLocation(ctx, id, values),
);

export const saveDocument = action(
  "stock.write",
  z.object({ id: id.nullable(), values: documentSchema }),
  (ctx, { id, values }) => service.saveDocument(ctx, id, values),
);

export const confirmDocument = action(
  "stock.confirm",
  z.object({ id, confirmed }),
  (ctx, { id, confirmed }) => service.confirmDocument(ctx, id, confirmed),
);

export const prepare = action("stock.confirm", prepareSchema, service.prepare);

export const receiveTransfer = action(
  "stock.confirm",
  z.object({ id, values: receiveSchema, confirmed }),
  (ctx, { id, values, confirmed }) => service.receiveTransfer(ctx, id, values, confirmed),
);

/** El servicio exige un permiso u otro según el estado del documento. */
export const cancelDocument = action(
  "stock.read",
  z.object({ id, confirmed }),
  (ctx, { id, confirmed }) => service.cancelDocument(ctx, id, confirmed),
);

export const saveMinimums = action(
  "stock.write",
  z.object({ productId: id, values: minimumsSchema }),
  (ctx, { productId, values }) => service.saveMinimums(ctx, productId, values),
);

export const relocate = action("stock.confirm", relocateSchema, service.relocate);

/** Para las líneas: productos activos que llevan existencias. */
export async function findGoods(q: string) {
  const ctx = await getContext();
  if (!ctx || !can(ctx.permissions, "stock.write")) return [];
  return searchGoods(ctx, String(q).slice(0, 100));
}
