"use server";
import { z } from "zod";
import { action } from "@/core/action";
import { percentSchema, priceListSchema, productTiersSchema } from "./schemas";
import * as service from "./service";

const id = z.string().min(1);

export const savePriceList = action(
  "product.price",
  z.object({ id: id.nullable(), values: priceListSchema }),
  (ctx, { id, values }) => service.savePriceList(ctx, id, values),
);

export const saveProductTiers = action(
  "product.price",
  z.object({ priceListId: id, values: productTiersSchema, isNew: z.boolean() }),
  (ctx, { priceListId, values, isNew }) =>
    service.saveProductTiers(ctx, priceListId, values, isNew),
);

export const adjustPriceList = action(
  "product.price",
  z.object({ id, percent: percentSchema }),
  (ctx, { id, percent }) => service.adjustPriceList(ctx, id, percent),
);
