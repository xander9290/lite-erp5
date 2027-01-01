"use server";
import { z } from "zod";
import { action } from "@/core/action";
import {
  cancelSchema,
  creditSchema,
  globalSchema,
  invoiceSchema,
  paymentFormSchema,
  paymentSchema,
  stampSchema,
} from "./schemas";
import * as service from "./service";
import * as stamping from "./stamping";

const id = z.string().min(1);
const confirmable = z.object({ id, confirmed: z.boolean() });

export const saveInvoice = action(
  "supplierInvoice.write",
  z.object({ id: id.nullable(), purchaseId: id, values: invoiceSchema }),
  (ctx, { values, ...of }) => service.saveInvoice(ctx, of, values),
);

export const confirmInvoice = action("supplierInvoice.confirm", id, service.confirmInvoice);

/** El servicio exige un permiso u otro según el estado de la factura. */
export const cancelInvoice = action("supplierInvoice.read", confirmable, (ctx, { id, confirmed }) =>
  service.cancelInvoice(ctx, id, confirmed),
);

export const addCredit = action(
  "supplierInvoice.confirm",
  z.object({ invoiceId: id, values: creditSchema }),
  (ctx, { invoiceId, values }) => service.addCredit(ctx, invoiceId, values),
);

export const cancelCredit = action(
  "supplierInvoice.confirm",
  confirmable,
  (ctx, { id, confirmed }) => service.cancelCredit(ctx, id, confirmed),
);

export const addPayment = action(
  "supplierInvoice.pay",
  z.object({
    supplierId: id,
    values: paymentSchema,
    expected: z.string().regex(/^-?\d+(\.\d+)?$/),
  }),
  (ctx, { supplierId, values, expected }) => service.addPayment(ctx, supplierId, values, expected),
);

export const cancelPayment = action("supplierInvoice.pay", confirmable, (ctx, { id, confirmed }) =>
  service.cancelPayment(ctx, id, confirmed),
);

export const stampSale = action(
  "sale.stamp",
  z.object({ saleId: id, replacesId: id.nullable(), values: stampSchema }),
  (ctx, { values, ...of }) => stamping.stampSale(ctx, { kind: "SALE", ...of }, values),
);

/** Una venta cobrada en caja la factura quien usa la caja. */
export const stampTicket = action(
  "pos.use",
  z.object({ saleId: id, values: stampSchema }),
  (ctx, { saleId, values }) => stamping.stampTicket(ctx, saleId, values),
);

export const stampPayment = action(
  "sale.stamp",
  z.object({ paymentId: id, replacesId: id.nullable(), values: paymentFormSchema }),
  (ctx, { values, ...of }) =>
    stamping.stampSale(ctx, { kind: "PAYMENT", ...of }, { ...values, cfdiUse: "" }),
);

export const stampCredit = action(
  "sale.stamp",
  z.object({
    saleId: id,
    returnId: id,
    replacesId: id.nullable(),
    values: paymentFormSchema,
  }),
  (ctx, { values, ...of }) =>
    stamping.stampSale(ctx, { kind: "CREDIT", ...of }, { ...values, cfdiUse: "" }),
);

export const stampGlobal = action("sale.stamp", globalSchema, stamping.stampGlobal);

// Con `null`, el servicio pide un permiso u otro: también cancela y consulta las Cartas Porte.
export const resendInvoice = action(null, id, stamping.resendInvoice);

export const discardInvoice = action(null, confirmable, (ctx, { id, confirmed }) =>
  stamping.discardInvoice(ctx, id, confirmed),
);

export const cancelSaleInvoice = action(
  null,
  z.object({ id, values: cancelSchema }),
  (ctx, { id, values }) => stamping.cancelSaleInvoice(ctx, id, values),
);

export const syncCancellation = action(null, id, stamping.syncCancellation);
