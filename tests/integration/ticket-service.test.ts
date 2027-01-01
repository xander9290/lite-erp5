import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Ctx } from "@/core/context";
import { db } from "@/core/db";
import { getSaleInvoice, ticketInvoice } from "@/modules/invoicing/sale-queries";
import { resendInvoice, stampTicket } from "@/modules/invoicing/stamping";
import { documentSchema } from "@/modules/inventory/schemas";
import * as inventory from "@/modules/inventory/service";
import * as pos from "@/modules/pos/service";
import * as counter from "@/modules/sales/counter";
import { chargeSchema, ticketReturnSchema } from "@/modules/sales/schemas";
import * as sales from "@/modules/sales/service";
import { newCompany } from "./helpers";

/** Administra y supervisa. */
let a: Ctx;
/** Solo usa la caja. */
let ana: Ctx;
let warehouseId: string;
let list: string;
let generic: string;
let customer: string;
let product: string;
let shift: string;
let stampReply: () => Response;

const FORM = { cfdiUse: "G03", paymentForm: "01" };
const stamped = () =>
  Response.json({
    status: "success",
    data: { uuid: randomUUID(), cfdi: "<cfdi/>", selloCFDI: "SELLO12345678" },
  });

beforeEach(async () => {
  stampReply = stamped;
  vi.stubEnv("SW_SAPIEN_ENV", "test");
  vi.stubEnv("SW_SAPIEN_TOKEN", "token-de-mentira");
  vi.stubGlobal("fetch", async () => stampReply());

  a = await newCompany();
  const { companyId } = a;
  await db.company.update({
    where: { id: companyId },
    data: {
      taxId: `EKU${randomUUID().slice(0, 9).replace("-", "0").toUpperCase()}`,
      legalName: "Escuela Kemper",
      taxRegime: "601",
      fiscalZip: "42501",
    },
  });
  warehouseId = (await db.warehouse.findFirstOrThrow({ where: { companyId } })).id;
  await db.shippingMethod.create({ data: { companyId, name: "Mostrador", type: "IN_STORE" } });
  list = (await db.priceList.create({ data: { companyId, name: "Público", discount: 0 } })).id;
  generic = (await counter.genericCustomer(a)).id;
  await db.contact.update({ where: { id: generic }, data: { priceListId: list } });
  customer = (
    await db.contact.create({
      data: {
        companyId,
        name: "Cliente",
        legalName: "Universidad Robótica",
        taxId: "URE180429TM6",
        taxRegime: "601",
        cfdiUse: "G03",
        isCustomer: true,
        addresses: {
          create: {
            position: 0,
            country: "México",
            label: "Fiscal",
            street: "Uno",
            zip: "86991",
            kind: "FISCAL",
          },
        },
      },
    })
  ).id;
  // Cuesta 60 y se vende en 100 más IVA: 116. Con 10 en existencia.
  const unit = await db.unit.findFirstOrThrow({ where: { companyId, name: "Pieza" } });
  await db.unit.update({ where: { id: unit.id }, data: { satCode: "H87" } });
  const tax = await db.tax.findFirstOrThrow({ where: { companyId, isDefault: true } });
  product = (
    await db.product.create({
      data: {
        companyId,
        sku: "P1",
        name: "Martillo",
        type: "GOOD",
        unitId: unit.id,
        price: 100,
        satCode: "27111602",
      },
    })
  ).id;
  await db.productTax.create({ data: { companyId, productId: product, taxId: tax.id } });
  const doc = await inventory.saveDocument(
    a,
    null,
    documentSchema.parse({
      ...{ type: "IN", warehouseId, toWarehouseId: "", reason: "Compra" },
      lines: [
        {
          ...{ productId: product, productLabel: "", quantity: "10", unitCost: "60" },
          ...{ lotCode: "", expiresAt: "", locationId: "", toLocationId: "" },
        },
      ],
    }),
  );
  await inventory.confirmDocument(a, doc.id, true);

  const user = await db.user.create({
    data: { name: "Ana", email: `${randomUUID()}@example.test` },
  });
  const role = await db.role.findFirstOrThrow({ where: { companyId } });
  await db.membership.create({ data: { companyId, userId: user.id, roleId: role.id } });
  ana = { ...a, userId: user.id, permissions: ["pos.use"] };
  const register = await pos.saveRegister(a, null, {
    name: "Caja 1",
    warehouseId,
    mode: "STORE",
    active: true,
  });
  shift = (await pos.openShift(ana, { registerId: register.id, openingCash: "0" })).id;
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

/** Dos martillos a Público en general: 232. */
const sell = (method: "CASH" | "CREDIT_CARD" = "CASH", customerId = generic) =>
  counter.chargeSale(
    ana,
    chargeSchema.parse({
      ...{ id: randomUUID(), customerId, total: "232.00" },
      payments: [{ method, amount: "232", reference: "" }],
      lines: [
        {
          ...{ productId: product, productLabel: "", quantity: "2", source: list },
          ...{ unitPrice: "", discount: "", lotCode: "" },
        },
      ],
    }),
  );
async function giveBack(id: string, quantity: string, changes = {}, confirmed = true, ctx = a) {
  const { id: lineId } = await db.saleLine.findFirstOrThrow({ where: { saleId: id } });
  return counter.returnTicket(
    ctx,
    id,
    ticketReturnSchema.parse({
      ...{ reason: "No le quedó", shiftId: shift, method: "CASH", reference: "" },
      quantities: { [lineId]: quantity },
      ...changes,
    }),
    confirmed,
  );
}
const stock = async () =>
  Number(
    (await db.stockMove.aggregate({ where: { productId: product }, _sum: { quantity: true } }))._sum
      .quantity,
  );
const cash = async () =>
  Number(
    (await pos.shiftCash(db, await db.shift.findUniqueOrThrow({ where: { id: shift } }))).expected,
  );

test("devuelve, regresa la mercancía y el efectivo sale del turno", async () => {
  const { id } = await sell();
  await expect(giveBack(id, "1", {}, false)).rejects.toThrow("Se reembolsarán $116.00 en efectivo");
  expect(await stock()).toBe(8);
  await giveBack(id, "1");
  expect(await stock()).toBe(9);
  expect(await cash()).toBe(116);
  expect(Number((await db.sale.findUniqueOrThrow({ where: { id } })).balance)).toBe(0);
  expect(await counter.getTicket(ana, id)).toMatchObject({
    change: "$0.00",
    payments: [{ amount: "$232.00" }],
    lines: [{ left: "1" }],
    returns: [{ total: "$116.00" }],
    refunds: [{ amount: "$116.00" }],
  });
  await expect(giveBack(id, "2")).rejects.toThrow("solo quedan 1");
  await expect(giveBack(id, "1", {}, true, ana)).rejects.toThrow("supervisa");
});

test("no reembolsa más efectivo del que hay ni de un turno cerrado", async () => {
  const { id } = await sell("CREDIT_CARD");
  await expect(giveBack(id, "1")).rejects.toThrow("no hay $116.00 en efectivo");
  expect(await stock()).toBe(8);
  await giveBack(id, "1", { method: "CREDIT_CARD" });
  const { otherPayments } = await pos.shiftCash(
    db,
    await db.shift.findUniqueOrThrow({ where: { id: shift } }),
  );
  expect(otherPayments).toEqual({ CREDIT_CARD: "116.00" });
  await pos.closeShift(ana, shift, "0", true);
  await expect(giveBack(id, "1")).rejects.toThrow("ya está cerrado");
});

test("si la venta debe, la devolución baja primero lo que debe", async () => {
  const { id } = await sell();
  const { paymentId } = await db.paymentLine.findFirstOrThrow({ where: { saleId: id } });
  await sales.cancelPayment(a, paymentId, true);
  await expect(giveBack(id, "1", {}, false)).rejects.toThrow("No hay nada que reembolsar");
  await giveBack(id, "1");
  expect(Number((await db.sale.findUniqueOrThrow({ where: { id } })).balance)).toBe(116);
  expect(await counter.getTicket(ana, id)).toMatchObject({ paid: false, refunds: [] });
});

test("encuentra un ticket por folio o solo por su número", async () => {
  const sale = await sell();
  const number = String(Number(sale.folio.split("/")[2]));
  expect((await counter.findTicket(ana, number)).id).toBe(sale.id);
  expect((await counter.findTicket(ana, sale.folio.toLowerCase())).id).toBe(sale.id);
  await expect(counter.findTicket(ana, "999")).rejects.toThrow("No hay una venta de caja");
  await expect(counter.findTicket({ ...ana, branchIds: [] }, sale.folio)).rejects.toThrow("No hay");
});

test("pasa la venta y su cobro a quien pide factura, y la timbra el cajero", async () => {
  const { id } = await sell();
  await expect(counter.changeCustomer(ana, id, generic)).rejects.toThrow("no tiene RFC");
  await counter.changeCustomer(ana, id, customer);
  const sale = await db.sale.findUniqueOrThrow({
    where: { id },
    include: { payments: { include: { payment: true } } },
  });
  expect(sale).toMatchObject({
    customerId: customer,
    customerName: "Universidad Robótica",
    customerTaxId: "URE180429TM6",
    cfdiUse: "G03",
  });
  expect(sale.payments[0].payment.customerId).toBe(customer);
  await expect(counter.changeCustomer(ana, id, customer)).rejects.toThrow("Público en general");

  const invoice = await stampTicket(ana, id, FORM);
  expect(await ticketInvoice(ana, id)).toMatchObject({ id: invoice.id, stamped: true });
  // La imprime, pero no ve las de Ventas ni las puede timbrar.
  expect(await getSaleInvoice(ana, invoice.id)).toMatchObject({ status: "STAMPED" });
  await db.sale.update({ where: { id }, data: { shiftId: null } });
  expect(await getSaleInvoice(ana, invoice.id)).toBeNull();
  await expect(stampTicket(ana, id, FORM)).rejects.toThrow("no se hizo en una caja");
});

test("una venta con factura vigente o sin pagar no cambia de cliente", async () => {
  const { id } = await sell();
  const { paymentId } = await db.paymentLine.findFirstOrThrow({ where: { saleId: id } });
  await sales.cancelPayment(a, paymentId, true);
  await expect(counter.changeCustomer(ana, id, customer)).rejects.toThrow("debe estar pagada");
  const other = await sell();
  await db.saleInvoice.create({
    data: {
      ...{ companyId: a.companyId, kind: "GLOBAL", status: "STAMPED", folio: "FGL/00001" },
      ...{ customerName: "PUBLICO EN GENERAL", customerTaxId: "XAXX010101000", total: 232 },
      ...{ environment: "test", customId: randomUUID(), sentAt: new Date(), payload: "{}" },
      sales: { create: { saleId: other.id, total: 232 } },
    },
  });
  await expect(counter.changeCustomer(ana, other.id, customer)).rejects.toThrow("FGL/00001");
});

test("un envío sin respuesta lo consulta el cajero, y uno rechazado se corrige", async () => {
  const { id } = await sell();
  await counter.changeCustomer(ana, id, customer);
  stampReply = () => new Response("", { status: 502 });
  const invoice = await stampTicket(ana, id, FORM);
  expect(await ticketInvoice(ana, id)).toMatchObject({ status: "PENDING", canResend: true });
  stampReply = stamped;
  await resendInvoice(ana, invoice.id);
  expect(await ticketInvoice(ana, id)).toMatchObject({ status: "STAMPED" });
});
