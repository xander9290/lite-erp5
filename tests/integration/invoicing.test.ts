import { beforeEach, expect, test } from "vitest";
import type { Ctx } from "@/core/context";
import { addDays, today } from "@/core/dates";
import { db } from "@/core/db";
import * as queries from "@/modules/invoicing/queries";
import {
  creditSchema,
  invoiceSchema,
  paymentSchema,
  type InvoiceValues,
} from "@/modules/invoicing/schemas";
import * as service from "@/modules/invoicing/service";
import { purchaseSchema, receiptSchema } from "@/modules/purchases/schemas";
import * as purchases from "@/modules/purchases/service";
import { newCompany } from "./helpers";

const all = { q: "", page: 1, filters: {} };

let a: Ctx;
let me: string;
let warehouse: string;
let supplier: string;
let product: string;

beforeEach(async () => {
  a = await newCompany();
  const { companyId, userId } = a;
  me = (await db.membership.findFirstOrThrow({ where: { companyId, userId } })).id;
  warehouse = (await db.warehouse.findFirstOrThrow({ where: { companyId } })).id;
  const term = await db.paymentTerm.findFirstOrThrow({ where: { companyId, days: 30 } });
  supplier = await newSupplier({ supplierTermId: term.id });
  const { id: unitId } = await db.unit.findFirstOrThrow({ where: { companyId, name: "Pieza" } });
  const tax = await db.tax.findFirstOrThrow({ where: { companyId, isDefault: true } });
  product = (
    await db.product.create({
      data: { companyId, sku: "F1", name: "Prod F1", type: "GOOD", unitId },
    })
  ).id;
  await db.productTax.create({ data: { companyId, productId: product, taxId: tax.id } });
});

const newSupplier = async (data = {}) =>
  (
    await db.contact.create({
      data: { companyId: a.companyId, name: "Proveedor", isSupplier: true, ...data },
    })
  ).id;

/** Compra confirmada de 20 piezas a $10 más IVA. */
async function order(supplierId = supplier) {
  const { id } = await purchases.savePurchase(
    a,
    null,
    purchaseSchema.parse({
      supplierId,
      supplierLabel: "",
      buyerId: me,
      warehouseId: warehouse,
      date: "2026-12-01",
      expectedDate: "",
      notes: "",
      lines: [
        {
          productId: product,
          productLabel: "",
          unitName: "",
          quantity: "20",
          unitCost: "10",
          discount: "",
        },
      ],
    }),
  );
  await purchases.confirmPurchase(a, id, true);
  return id;
}

async function receive(purchaseId: string, quantity = "10") {
  const line = await db.purchaseLine.findFirstOrThrow({ where: { purchaseId } });
  const { id } = await purchases.receivePurchase(
    a,
    purchaseId,
    receiptSchema.parse({
      receivedById: me,
      warehouseId: warehouse,
      reference: "",
      lines: [{ purchaseLineId: line.id, quantity, lotCode: "", expiresAt: "", unitCost: "" }],
    }),
  );
  return id;
}

async function giveBack(purchaseId: string, receiptId: string, quantity: string) {
  const line = await db.receiptLine.findFirstOrThrow({ where: { receiptId } });
  return purchases.returnPurchase(a, purchaseId, {
    warehouseId: warehouse,
    reason: "Dañado",
    quantities: { [line.id]: quantity },
  });
}

let count = 0;
const save = (
  purchaseId: string,
  receiptIds: string[],
  changes: Partial<InvoiceValues> = {},
  id: string | null = null,
  ctx = a,
) =>
  service.saveInvoice(
    ctx,
    { id, purchaseId },
    invoiceSchema.parse({
      receiptIds,
      reference: `F-${++count}`,
      uuid: "",
      date: "2026-12-10",
      total: "116",
      differenceReason: "",
      notes: "",
      ...changes,
    }),
  );

/** Factura confirmada de una recepción de $116. */
async function invoice(supplierId = supplier) {
  const purchaseId = await order(supplierId);
  const receiptId = await receive(purchaseId);
  const { id } = await save(purchaseId, [receiptId]);
  await service.confirmInvoice(a, id);
  return { id, purchaseId, receiptId };
}

const get = (id: string) => db.supplierInvoice.findUniqueOrThrow({ where: { id } });
const balance = async (id: string) => (await get(id)).balance.toNumber();

const pay = (amounts: Record<string, string>, total: string, supplierId = supplier) =>
  service.addPayment(
    a,
    supplierId,
    paymentSchema.parse({ date: "2026-12-20", method: "TRANSFER", reference: "", amounts }),
    total,
  );

const credit = (id: string, amount: string) =>
  service.addCredit(
    a,
    id,
    creditSchema.parse({ reference: "", date: "2026-12-15", reason: "Devolución", amount }),
  );

test("la deuda nace al confirmar y vence según el plazo del proveedor", async () => {
  const purchaseId = await order();
  const receiptId = await receive(purchaseId);
  expect((await queries.listUnbilled(a, all)).rows).toMatchObject([
    { id: receiptId, total: "$116.00" },
  ]);
  const kept = async (...tags: string[]) => (await queries.listUnbilled(a, { ...all, tags })).total;
  expect([await kept("nada"), await kept("nada", "COM/")]).toEqual([0, 1]);
  const { id, folio } = await save(purchaseId, [receiptId]);
  expect(folio).toMatch(/\bFPR\/00001$/);
  expect(await balance(id)).toBe(0);
  expect((await queries.listUnbilled(a, all)).total).toBe(0);

  await service.confirmInvoice(a, id);
  const saved = await get(id);
  expect([saved.balance, saved.expected].map(Number)).toEqual([116, 116]);
  expect(saved.dueDate).toEqual(new Date("2027-01-09"));
  await expect(service.confirmInvoice(a, id)).rejects.toThrow("ya no es un borrador");
  await expect(save(purchaseId, [receiptId], {}, id)).rejects.toThrow("Solo se puede editar");
  expect((await queries.listInvoices(a, all, true)).rows).toMatchObject([{ id }]);
  expect((await queries.payableSummary(a)).owed).toBe("$116.00");
});

test("una recepción va en una sola factura vigente y no se factura lo ajeno", async () => {
  const purchaseId = await order();
  const [first, second] = [await receive(purchaseId), await receive(purchaseId, "5")];
  const { id } = await save(purchaseId, [first]);
  await expect(save(purchaseId, [first, second])).rejects.toThrow("ya está en la factura");
  const other = await order();
  await expect(save(other, [second])).rejects.toThrow("no existe o está anulada");
  const racing = await Promise.allSettled([
    save(purchaseId, [second], { total: "58" }),
    save(purchaseId, [second], { total: "58" }),
  ]);
  expect(racing.filter((r) => r.status === "fulfilled")).toHaveLength(1);

  await service.cancelInvoice(a, id, true);
  await expect(save(purchaseId, [first])).resolves.toBeTruthy();
});

test("no se repiten el folio del proveedor ni el folio fiscal entre las vigentes", async () => {
  const purchaseId = await order();
  const [first, second] = [await receive(purchaseId), await receive(purchaseId)];
  const uuid = "a1b2c3d4-0000-4000-8000-123456789abc";
  const { id } = await save(purchaseId, [first], { reference: "x-1", uuid });
  await expect(save(purchaseId, [second], { reference: "X-1" })).rejects.toThrow("ya está regist");
  await expect(save(purchaseId, [second], { uuid })).rejects.toThrow("ya está registrada");

  const other = await newSupplier({ name: "Otro" });
  const theirs = await order(other);
  await expect(save(theirs, [await receive(theirs)], { reference: "X-1" })).resolves.toBeTruthy();

  await service.cancelInvoice(a, id, true);
  await expect(save(purchaseId, [second], { reference: "X-1", uuid })).resolves.toBeTruthy();
});

test("si el total no coincide con lo recibido se pide el motivo", async () => {
  const purchaseId = await order();
  const receiptId = await receive(purchaseId);
  const values = { reference: "D-1", total: "120" };
  const { id } = await save(purchaseId, [receiptId], values);
  await expect(service.confirmInvoice(a, id)).rejects.toThrow("Escribe el motivo");
  await save(purchaseId, [receiptId], { ...values, differenceReason: "Flete" }, id);
  await service.confirmInvoice(a, id);
  expect(await balance(id)).toBe(120);
  expect((await queries.getInvoice(a, id))!.difference).toBe("$4.00");
});

test("lo devuelto antes se descuenta; lo devuelto después pide nota de crédito", async () => {
  const purchaseId = await order();
  const receiptId = await receive(purchaseId);
  const before = await giveBack(purchaseId, receiptId, "2");
  const { id } = await save(purchaseId, [receiptId], { total: "92.80" });
  await service.confirmInvoice(a, id);
  expect(await balance(id)).toBe(92.8);
  await expect(purchases.cancelReturn(a, before.id, true)).rejects.toThrow("ya la descuenta");
  await expect(purchases.cancelReceipt(a, receiptId, true)).rejects.toThrow();

  await giveBack(purchaseId, receiptId, "1");
  expect((await queries.getInvoice(a, id))!.missingCredit?.value).toBe("11.60");
  const note = await credit(id, "11.60");
  expect(await balance(id)).toBe(81.2);
  expect((await queries.getInvoice(a, id))!.missingCredit).toBeNull();
  await expect(credit(id, "90")).rejects.toThrow("Quedan $81.20");
  await service.cancelCredit(a, note.id, true);
  await expect(service.cancelCredit(a, note.id, true)).rejects.toThrow("Ya está anulada");
  expect(await balance(id)).toBe(92.8);
});

test("un pago cubre varias facturas y al anularlo se recuperan los saldos", async () => {
  const [one, two] = [await invoice(), await invoice()];
  await expect(pay({ [one.id]: "116.01" }, "116.01")).rejects.toThrow("pasa del saldo pendiente");
  await expect(pay({ [one.id]: "" }, "0")).rejects.toThrow("al menos una factura");
  await expect(pay({ [one.id]: "10" }, "11")).rejects.toThrow("Los saldos cambiaron");
  const payment = await pay({ [one.id]: "116", [two.id]: "50" }, "166");
  expect(payment.folio).toMatch(/\bPAG\/00001$/);
  expect([await balance(one.id), await balance(two.id)]).toEqual([0, 66]);
  await expect(service.cancelInvoice(a, one.id, true)).rejects.toThrow("Anula primero");

  await service.cancelPayment(a, payment.id, true);
  await expect(service.cancelPayment(a, payment.id, true)).rejects.toThrow("Ya está anulado");
  expect([await balance(one.id), await balance(two.id)]).toEqual([116, 116]);

  const racing = await Promise.allSettled([
    pay({ [one.id]: "116" }, "116"),
    pay({ [one.id]: "116" }, "116"),
  ]);
  expect(racing.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  expect(await balance(one.id)).toBe(0);
});

test("el saldo a favor se usa en otra factura o se reembolsa", async () => {
  const [paid, owed] = [await invoice(), await invoice()];
  await pay({ [paid.id]: "116" }, "116");
  await credit(paid.id, "100");
  expect(await balance(paid.id)).toBe(-100);
  expect((await queries.payableSummary(a)).credit).toBe("$100.00");

  const mixed = await pay({ [paid.id]: "40", [owed.id]: "116" }, "76");
  expect(mixed.amount.toNumber()).toBe(76);
  expect([await balance(paid.id), await balance(owed.id)]).toEqual([-60, 0]);
  await expect(pay({ [paid.id]: "61" }, "-61")).rejects.toThrow("pasa del saldo a favor");
  const refund = await pay({ [paid.id]: "60" }, "-60");
  expect((await queries.getPayment(a, refund.id))!.kind).toBe("Reembolso");
  expect(await balance(paid.id)).toBe(0);
});

test("por pagar: cada proveedor con su saldo por antigüedad", async () => {
  for (const late of [0, 1, 30, 31, 60, 61, 90, 91]) {
    const { id } = await invoice();
    await db.supplierInvoice.update({
      where: { id },
      data: { dueDate: new Date(addDays(today(), -late)), balance: late + 1 },
    });
  }
  const { id } = await invoice();
  await db.supplierInvoice.update({ where: { id }, data: { balance: -50 } });
  const list = async (estado = "", q = "") =>
    queries.listPayables(a, { q, page: 1, filters: { estado } });
  expect(await list()).toMatchObject({
    rows: [
      {
        id: supplier,
        current: "$1.00",
        d30: "$33.00",
        d60: "$93.00",
        d90: "$153.00",
        older: "$92.00",
        credit: "$50.00",
        balance: "$322.00",
      },
    ],
    total: 1,
  });
  expect((await list("vencida")).total).toBe(1);
  expect((await list("a-favor")).total).toBe(1);
  expect((await list("", "nadie")).total).toBe(0);
  expect((await queries.listPayables(await newCompany(), all)).total).toBe(0);
});

test("no se mezclan proveedores ni empresas, y cancelar respeta los permisos", async () => {
  const mine = await invoice();
  const other = await newSupplier({ name: "Otro" });
  const theirs = await invoice(other);
  await expect(pay({ [mine.id]: "1", [theirs.id]: "1" }, "2")).rejects.toThrow(
    "no es de este proveedor",
  );
  const b = await newCompany();
  expect(await queries.getInvoice(b, mine.id)).toBeNull();
  await expect(service.cancelInvoice(b, mine.id, true)).rejects.toThrow("no existe");
  await expect(save(mine.purchaseId, [mine.receiptId], {}, null, b)).rejects.toThrow("no existe");
  const writer = { ...a, permissions: ["supplierInvoice.read", "supplierInvoice.write"] };
  await expect(service.cancelInvoice(writer, mine.id, true)).rejects.toThrow("No tienes permiso");
});

test("una recepción facturada no se anula", async () => {
  const { id, receiptId } = await invoice();
  await expect(purchases.cancelReceipt(a, receiptId, true)).rejects.toThrow("Cancélala primero");
  await service.cancelInvoice(a, id, true);
  await expect(purchases.cancelReceipt(a, receiptId, true)).resolves.toBeUndefined();
});
