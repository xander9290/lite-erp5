"use server";
import { z } from "zod";
import { action } from "@/core/action";
import { getContext } from "@/core/context";
import { can } from "@/core/permissions";
import { searchContacts } from "@/modules/contacts";
import { searchProducts } from "@/modules/products";
import * as queries from "./queries";
import { purchaseSchema, receiptSchema, returnSchema } from "./schemas";
import * as service from "./service";

const id = z.string().min(1);
const confirmed = z.boolean();
const confirmable = z.object({ id, confirmed });

export const savePurchase = action(
  "purchase.write",
  z.object({ id: id.nullable(), values: purchaseSchema }),
  (ctx, { id, values }) => service.savePurchase(ctx, id, values),
);

export const confirmPurchase = action("purchase.confirm", confirmable, (ctx, { id, confirmed }) =>
  service.confirmPurchase(ctx, id, confirmed),
);

/** El servicio exige un permiso u otro según el estado de la compra. */
export const cancelPurchase = action("purchase.read", confirmable, (ctx, { id, confirmed }) =>
  service.cancelPurchase(ctx, id, confirmed),
);

export const closePurchase = action(
  "purchase.confirm",
  z.object({ id, close: z.boolean(), confirmed }),
  (ctx, { id, close, confirmed }) => service.closePurchase(ctx, id, close, confirmed),
);

export const receivePurchase = action(
  "purchase.receive",
  z.object({ purchaseId: id, values: receiptSchema }),
  (ctx, { purchaseId, values }) => service.receivePurchase(ctx, purchaseId, values),
);

export const cancelReceipt = action("purchase.receive", confirmable, (ctx, { id, confirmed }) =>
  service.cancelReceipt(ctx, id, confirmed),
);

export const returnPurchase = action(
  "purchase.receive",
  z.object({ purchaseId: id, values: returnSchema }),
  (ctx, { purchaseId, values }) => service.returnPurchase(ctx, purchaseId, values),
);

export const cancelReturn = action("purchase.receive", confirmable, (ctx, { id, confirmed }) =>
  service.cancelReturn(ctx, id, confirmed),
);

async function buyer() {
  const ctx = await getContext();
  return ctx && can(ctx.permissions, "purchase.write") ? ctx : null;
}

export async function findSuppliers(q: string) {
  const ctx = await buyer();
  return ctx ? searchContacts(ctx, String(q).slice(0, 100), "isSupplier") : [];
}

export async function findPurchaseProducts(q: string) {
  const ctx = await buyer();
  return ctx ? searchProducts(ctx, String(q).slice(0, 100), "isPurchased") : [];
}

export async function getPurchaseProducts(ids: string[], supplierId: string) {
  const ctx = await buyer();
  const input = z.object({ ids: z.array(z.string()).max(500), supplierId: z.string() });
  const parsed = input.safeParse({ ids, supplierId });
  return ctx && parsed.success
    ? queries.purchaseProducts(ctx, parsed.data.ids, parsed.data.supplierId)
    : [];
}
