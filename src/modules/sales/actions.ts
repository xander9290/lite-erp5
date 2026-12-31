"use server";
import { z } from "zod";
import { action } from "@/core/action";
import { getContext } from "@/core/context";
import { can } from "@/core/permissions";
import { searchContacts } from "@/modules/contacts";
import { searchProducts } from "@/modules/products";
import * as queries from "./queries";
import { collectSchema, paymentSchema, returnSchema, saleSchema } from "./schemas";
import * as service from "./service";

const id = z.string().min(1);
const confirmable = z.object({ id, confirmed: z.boolean() });

export const saveSale = action(
  "sale.write",
  z.object({ id: id.nullable(), values: saleSchema }),
  (ctx, { id, values }) => service.saveSale(ctx, id, values),
);

export const confirmSale = action("sale.confirm", confirmable, (ctx, { id, confirmed }) =>
  service.confirmSale(ctx, id, confirmed),
);

/** El servicio exige un permiso u otro según el estado de la venta. */
export const cancelSale = action("sale.read", confirmable, (ctx, { id, confirmed }) =>
  service.cancelSale(ctx, id, confirmed),
);

export const addPayment = action(
  "sale.collect",
  z.object({ saleId: id, values: paymentSchema, refund: z.boolean() }),
  (ctx, { saleId, values, refund }) => service.addPayment(ctx, saleId, values, refund),
);

export const collectPayment = action(
  "sale.collect",
  z.object({ customerId: id, values: collectSchema }),
  (ctx, { customerId, values }) => service.collectPayment(ctx, customerId, values),
);

export const cancelPayment = action("sale.collect", confirmable, (ctx, { id, confirmed }) =>
  service.cancelPayment(ctx, id, confirmed),
);

export const addReturn = action(
  "sale.confirm",
  z.object({ saleId: id, values: returnSchema }),
  (ctx, { saleId, values }) => service.addReturn(ctx, saleId, values),
);

export const cancelReturn = action("sale.confirm", confirmable, (ctx, { id, confirmed }) =>
  service.cancelReturn(ctx, id, confirmed),
);

async function seller() {
  const ctx = await getContext();
  return ctx && can(ctx.permissions, "sale.write") ? ctx : null;
}

export async function findCustomers(q: string) {
  const ctx = await seller();
  return ctx ? searchContacts(ctx, String(q).slice(0, 100), "isCustomer") : [];
}

export async function findSaleProducts(q: string) {
  const ctx = await seller();
  return ctx ? searchProducts(ctx, String(q).slice(0, 100), "isSold") : [];
}

export async function getSaleCustomer(id: string) {
  const ctx = await seller();
  return ctx && queries.saleCustomer(ctx, String(id));
}

export async function getSaleProduct(id: string) {
  const ctx = await seller();
  return ctx ? (await queries.saleProducts(ctx, [String(id)]))[0] : undefined;
}
