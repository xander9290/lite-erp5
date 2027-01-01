"use server";
import { z } from "zod";
import { action } from "@/core/action";
import { getContext } from "@/core/context";
import { UserError } from "@/core/errors";
import { can } from "@/core/permissions";
import { deliverySchema } from "@/core/shipping";
import { registerDelivery, searchContacts } from "@/modules/contacts";
import { searchProducts } from "@/modules/products";
import * as bills from "./bills";
import * as counter from "./counter";
import * as couriers from "./couriers";
import * as kitchen from "./kitchen";
import { salesMonitor, type SalesReport } from "./monitor";
import * as receipts from "./receipts";
import * as queries from "./queries";
import {
  billTicketSchema,
  cancelItemsSchema,
  chargeSchema,
  collectSchema,
  monitorSchema,
  moveSchema,
  paymentSchema,
  returnSchema,
  saleSchema,
  sendOutSchema,
  settleSchema,
  splitSchema,
  ticketCustomerSchema,
  ticketReturnSchema,
  ticketSchema,
  ticketSearchSchema,
} from "./schemas";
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

export const parkSale = action("pos.use", ticketSchema.omit({ bill: true }), counter.parkSale);

export const chargeSale = action(
  "pos.use",
  z.object({ values: chargeSchema, confirmed: z.boolean() }),
  (ctx, { values, confirmed }) => counter.chargeSale(ctx, values, confirmed),
);

export const saveBill = action(
  "pos.order",
  z.object({ values: billTicketSchema, send: z.boolean() }),
  (ctx, { values, send }) => bills.saveBill(ctx, values, send),
);

export const sendOut = action(
  "pos.order",
  sendOutSchema.extend({ confirmed: z.boolean() }),
  (ctx, { confirmed, ...input }) => couriers.sendOut(ctx, input, confirmed),
);
export const undoSendOut = action("pos.order", confirmable, (ctx, { id, confirmed }) =>
  couriers.undoSendOut(ctx, id, confirmed),
);
export const settleCourier = action(
  "pos.use",
  settleSchema.extend({ confirmed: z.boolean() }),
  (ctx, { confirmed, ...input }) => couriers.settleCourier(ctx, input, confirmed),
);

/** Repite el ticket en la impresora de la caja. */
export const printTicket = action("pos.use", id, receipts.printTicket);
export const printBill = action("pos.order", id, receipts.printBill);

export const moveBill = action(
  "pos.order",
  z.object({ id, values: moveSchema, confirmed: z.boolean() }),
  (ctx, { id, values, confirmed }) => bills.moveBill(ctx, id, values.tableId, confirmed),
);

export const splitBill = action(
  "pos.order",
  z.object({ id, values: splitSchema }),
  (ctx, { id, values }) => bills.splitBill(ctx, id, values),
);

export const cancelBill = action("pos.order", confirmable, (ctx, { id, confirmed }) =>
  bills.cancelBill(ctx, id, confirmed),
);

export const cancelItems = action(
  "pos.supervise",
  z.object({ id, values: cancelItemsSchema, confirmed: z.boolean() }),
  (ctx, { id, values, confirmed }) => bills.cancelItems(ctx, id, values, confirmed),
);

export const setItemReady = action(
  "kitchen.use",
  z.object({ id, ready: z.boolean() }),
  (ctx, { id, ready }) => kitchen.setItemReady(ctx, id, ready),
);

export const setOrderDone = action(
  "kitchen.use",
  z.object({ id, done: z.boolean() }),
  (ctx, { id, done }) => kitchen.setOrderDone(ctx, id, done),
);

export const saveDelivery = action(
  "pos.order",
  z.object({ values: deliverySchema, confirmed: z.boolean() }),
  (ctx, { values, confirmed }) => registerDelivery(ctx, values, confirmed),
);

/** Solo un borrador: lo demás pide permisos de Ventas. */
export const discardTicket = action("pos.use", confirmable, (ctx, { id, confirmed }) =>
  service.cancelSale(ctx, id, confirmed),
);

export const findTicket = action("pos.use", ticketSearchSchema, (ctx, { folio }) =>
  counter.findTicket(ctx, folio),
);

export const changeTicketCustomer = action(
  "pos.use",
  z.object({ id, values: ticketCustomerSchema }),
  (ctx, { id, values }) => counter.changeCustomer(ctx, id, values.customerId),
);

export const returnTicket = action(
  "pos.supervise",
  z.object({ id, values: ticketReturnSchema, confirmed: z.boolean() }),
  (ctx, { id, values, confirmed }) => counter.returnTicket(ctx, id, values, confirmed),
);

/** Quien captura ventas, en Ventas, en la caja o en las mesas. */
async function seller() {
  const ctx = await getContext();
  return ctx && (can(ctx.permissions, "sale.write") || can(ctx.permissions, "pos.order"))
    ? ctx
    : null;
}

export async function findCounterProducts(q: string) {
  const ctx = await seller();
  return ctx
    ? counter.counterProducts(ctx, String(q).slice(0, 100))
    : { exact: false, label: null, products: [] };
}

export async function getSaleProducts(ids: string[]) {
  const ctx = await seller();
  return ctx ? queries.saleProducts(ctx, ids.slice(0, 500).map(String)) : [];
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

/** No usa `action`: devuelve el informe y no cambia nada que haya que volver a consultar. */
export async function viewMonitor(
  input: z.input<typeof monitorSchema>,
): Promise<{ error?: string; report?: SalesReport }> {
  const ctx = await getContext();
  if (!ctx || !can(ctx.permissions, "pos.monitor")) return { error: "No tienes permiso." };
  const parsed = monitorSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  try {
    return { report: await salesMonitor(ctx, parsed.data) };
  } catch (e) {
    if (e instanceof UserError) return { error: e.message };
    throw e;
  }
}
