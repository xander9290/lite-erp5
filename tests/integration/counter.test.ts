import { randomUUID } from "node:crypto";
import { beforeEach, expect, test } from "vitest";
import type { Ctx } from "@/core/context";
import { db } from "@/core/db";
import { documentSchema } from "@/modules/inventory/schemas";
import * as inventory from "@/modules/inventory/service";
import { getShift } from "@/modules/pos/queries";
import * as pos from "@/modules/pos/service";
import * as counter from "@/modules/sales/counter";
import { getSaleValues } from "@/modules/sales/queries";
import { chargeSchema, ticketSchema, type ChargeValues } from "@/modules/sales/schemas";
import * as sales from "@/modules/sales/service";
import { newCompany } from "./helpers";

/** Administra y supervisa. */
let a: Ctx;
/** Solo usa la caja. */
let ana: Ctx;
let warehouseId: string;
let list: string;
let customerId: string;
let product: string;
let shift: string;

const newCashier = async (name: string): Promise<Ctx> => {
  const { companyId } = a;
  const user = await db.user.create({ data: { name, email: `${randomUUID()}@example.test` } });
  const role = await db.role.findFirstOrThrow({ where: { companyId } });
  await db.membership.create({ data: { companyId, userId: user.id, roleId: role.id } });
  return { ...a, userId: user.id, permissions: ["pos.use"] };
};
async function openRegister(ctx: Ctx, name: string) {
  const { id } = await pos.saveRegister(a, null, {
    name,
    warehouseId,
    mode: "STORE",
    active: true,
  });
  return (await pos.openShift(ctx, { registerId: id, openingCash: "500" })).id;
}

let count = 0;
/** Cuesta 60 y se vende en 100 más IVA: 116. Con 10 en existencia. */
async function newProduct(data = {}, lot = {}) {
  const { companyId } = a;
  const unit = await db.unit.findFirstOrThrow({ where: { companyId, name: "Pieza" } });
  const tax = await db.tax.findFirstOrThrow({ where: { companyId, isDefault: true } });
  const sku = `CJ${++count}`;
  const { id } = await db.product.create({
    data: {
      companyId,
      sku,
      name: `Prod ${sku}`,
      type: "GOOD",
      unitId: unit.id,
      price: 100,
      ...data,
    },
  });
  await db.productTax.create({ data: { companyId, productId: id, taxId: tax.id } });
  const line = { lotCode: "", expiresAt: "", locationId: "", toLocationId: "", ...lot };
  const doc = await inventory.saveDocument(
    a,
    null,
    documentSchema.parse({
      ...{ type: "IN", warehouseId, toWarehouseId: "", reason: "Compra" },
      lines: [{ productId: id, productLabel: "", quantity: "10", unitCost: "60", ...line }],
    }),
  );
  await inventory.confirmDocument(a, doc.id, true);
  return id;
}

const line = (changes = {}) => ({
  ...{ productId: product, productLabel: "", quantity: "1", source: list, unitPrice: "" },
  ...{ discount: "", lotCode: "" },
  ...changes,
});
const ticket = (lines = [line()], id: string = randomUUID()) => ({ id, customerId, lines });
const cash = (amount: string) => ({ method: "CASH" as const, amount, reference: "" });
const card = (amount: string) => ({ method: "CREDIT_CARD" as const, amount, reference: "1234" });
const charge = (
  ctx: Ctx,
  values: ReturnType<typeof ticket>,
  total: string,
  payments: ChargeValues["payments"],
  confirmed = false,
) => counter.chargeSale(ctx, chargeSchema.parse({ ...values, total, payments }), confirmed);
const stock = async () =>
  Number(
    (await db.stockMove.aggregate({ where: { productId: product }, _sum: { quantity: true } }))._sum
      .quantity,
  );
const saleOf = (id: string) => db.sale.findUnique({ where: { id } });

beforeEach(async () => {
  a = await newCompany();
  const { companyId } = a;
  warehouseId = (await db.warehouse.findFirstOrThrow({ where: { companyId } })).id;
  await db.shippingMethod.create({ data: { companyId, name: "Mostrador", type: "IN_STORE" } });
  list = (await db.priceList.create({ data: { companyId, name: "Público", discount: 0 } })).id;
  customerId = (await counter.genericCustomer(a)).id;
  await db.contact.update({ where: { id: customerId }, data: { priceListId: list } });
  product = await newProduct();
  ana = await newCashier("Ana");
  shift = await openRegister(ana, "Caja 1");
});

test("cobra, entrega y guarda el cambio, aunque el almacén surta en etapas", async () => {
  await db.warehouse.update({ where: { id: warehouseId }, data: { pickSteps: 3 } });
  const { id } = await charge(ana, ticket([line({ quantity: "2" })]), "232.00", [cash("500")]);
  expect(await saleOf(id)).toMatchObject({
    status: "CONFIRMED",
    stage: "DELIVERED",
    shiftId: shift,
  });
  expect(Number((await saleOf(id))!.balance)).toBe(0);
  expect(await stock()).toBe(8);
  expect(await counter.getTicket(ana, id)).toMatchObject({
    isGeneric: true,
    register: "Caja 1",
    cashier: "Ana",
    lines: [{ price: "$116.00", total: "$232.00" }],
    taxes: [{ amount: "$32.00" }],
    total: "$232.00",
    payments: [{ name: "Efectivo", amount: "$500.00" }],
    change: "$268.00",
  });
  expect(await counter.takeOriginal(ana, id)).toBe(true);
  expect(await counter.takeOriginal(ana, id)).toBe(false);
});

test("con varias formas de pago solo el efectivo da cambio, y el corte las separa", async () => {
  await expect(charge(ana, ticket(), "116.00", [card("120")])).rejects.toThrow("da cambio");
  await expect(charge(ana, ticket(), "116.00", [card("50"), cash("60")])).rejects.toThrow(
    "Faltan $6.00",
  );
  const { id } = await charge(ana, ticket(), "116.00", [cash("70"), card("50")]);
  const lines = await db.paymentLine.findMany({
    where: { saleId: id },
    include: { payment: true },
  });
  expect(
    lines.map(({ payment: p }) => [p.method, Number(p.amount), p.shiftId === shift]).sort(),
  ).toEqual([
    ["CASH", 66, true],
    ["CREDIT_CARD", 50, true],
  ]);
  // Pagada con tarjeta, el efectivo entregado regresa completo: no hay cobro en efectivo.
  const second = await charge(ana, ticket(), "116.00", [card("116"), cash("20")]);
  expect(await db.paymentLine.count({ where: { saleId: second.id } })).toBe(1);

  expect(await getShift(ana, shift)).toMatchObject({ others: [], sales: [{ total: null }, {}] });
  const cardPayment = lines.find((l) => l.payment.method === "CREDIT_CARD")!;
  await expect(
    sales.cancelPayment(
      { ...ana, permissions: ["pos.use", "sale.collect"] },
      cardPayment.paymentId,
    ),
  ).rejects.toThrow("pide a quien supervisa");
  await pos.closeShift(ana, shift, "566", true);
  await sales.cancelPayment(a, cardPayment.paymentId, true);
  const closed = await getShift(ana, shift);
  expect(closed!.others).toEqual([{ name: "Tarjeta de crédito", amount: "$166.00" }]);
  expect(closed!.summary!.at(-1)!.amount).toBe("Cuadra");
});

test("si algo falla no queda nada guardado, y repetir el envío no duplica", async () => {
  const values = ticket([line({ quantity: "11" })]);
  await expect(charge(ana, values, "1276.00", [cash("1276")])).rejects.toThrow();
  expect(await saleOf(values.id)).toBeNull();
  expect(await db.payment.count({ where: { companyId: a.companyId } })).toBe(0);

  const good = ticket();
  await expect(charge(ana, good, "100.00", [cash("200")])).rejects.toThrow(
    "el total ahora es $116",
  );
  const results = await Promise.allSettled([
    charge(ana, good, "116.00", [cash("116")]),
    charge(ana, good, "116.00", [cash("116")]),
  ]);
  expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
  await expect(charge(ana, good, "116.00", [cash("116")])).rejects.toThrow("ya está cobrada");
  expect(await stock()).toBe(9);
});

test("sin turno no se vende, ni con un turno ya cerrado", async () => {
  const beto = await newCashier("Beto");
  await expect(charge(beto, ticket(), "116.00", [cash("116")])).rejects.toThrow("Abre tu turno");
  await pos.closeShift(ana, shift, "500", true);
  await expect(counter.parkSale(ana, ticketSchema.parse(ticket()))).rejects.toThrow(
    "Abre tu turno",
  );
});

test("el precio es el del cliente: cambiarlo o vender bajo el costo pide permiso", async () => {
  const other = await db.priceList.create({
    data: { companyId: a.companyId, name: "Remate", discount: 50 },
  });
  const pay = [cash("116")];
  await expect(charge(ana, ticket([line({ source: other.id })]), "58.00", pay)).rejects.toThrow(
    "cambiar el precio",
  );
  await expect(charge(ana, ticket([line({ source: "base" })]), "116.00", pay)).rejects.toThrow(
    "cambiar el precio",
  );
  await expect(charge(ana, ticket([line({ discount: "5" })]), "110.20", pay)).rejects.toThrow(
    "escribir precios ni descuentos",
  );
  await db.product.update({ where: { id: product }, data: { price: 50 } });
  await expect(charge(ana, ticket(), "58.00", pay)).rejects.toThrow("Requiere autorización");
  const boss = { ...ana, permissions: ["*"] };
  const values = ticket([line({ source: other.id })]);
  await expect(charge(boss, values, "29.00", pay)).rejects.toThrow("Por debajo del costo");
  await charge(boss, values, "29.00", pay, true);
  await db.contact.update({ where: { id: customerId }, data: { priceListId: null } });
  await expect(charge(ana, ticket([line({ source: "base" })]), "58.00", pay)).rejects.toThrow(
    "no tiene lista de precios",
  );
});

test("el límite de crédito no estorba a lo que se paga completo", async () => {
  await db.contact.update({ where: { id: customerId }, data: { creditLimit: 1 } });
  const { id } = await charge(ana, ticket(), "116.00", [cash("116")]);
  const { date, dueDate } = (await saleOf(id))!;
  expect(dueDate).toEqual(date);
});

test("una venta pendiente se retoma en otra caja y se descarta sin permisos de Ventas", async () => {
  const values = ticket();
  await counter.parkSale(ana, ticketSchema.parse(values));
  expect(await stock()).toBe(10);
  const beto = await newCashier("Beto");
  const second = await openRegister(beto, "Caja 2");
  expect(await counter.countPending(beto)).toBe(1);
  const found = (await counter.getPending(beto, values.id))!;
  const { lines } = found.values;
  await charge(beto, { ...values, lines: lines as typeof values.lines }, "116.00", [cash("116")]);
  expect(await saleOf(values.id)).toMatchObject({ shiftId: second });
  expect(await counter.countPending(beto)).toBe(0);
  // Ya cobrada, la abre otra caja de la sucursal, para facturarla; otra sucursal, no.
  expect(await counter.getTicket(ana, values.id)).not.toBeNull();
  expect(await counter.getTicket({ ...ana, branchIds: [] }, values.id)).toBeNull();
  await expect(sales.cancelSale(beto, values.id, true)).rejects.toThrow("No tienes permiso");

  const dropped = ticket();
  await counter.parkSale(ana, ticketSchema.parse(dropped));
  await sales.cancelSale(beto, dropped.id, true);
  expect(await counter.countPending(beto)).toBe(0);
});

test("una venta de Ventas no se toca desde la caja, y una pendiente confirmada allá deja la caja", async () => {
  const values = ticket();
  await counter.parkSale(ana, ticketSchema.parse(values));
  await sales.confirmSale(a, values.id);
  expect(await saleOf(values.id)).toMatchObject({ status: "CONFIRMED", shiftId: null });

  const draft = ticket();
  await counter.parkSale(ana, ticketSchema.parse(draft));
  await db.sale.update({ where: { id: draft.id }, data: { shiftId: null } });
  expect(await counter.getPending(ana, draft.id)).toBeNull();
  await expect(charge(ana, draft, "116.00", [cash("116")])).rejects.toThrow("se termina en Ventas");
  await expect(sales.cancelSale(ana, draft.id, true)).rejects.toThrow("No tienes permiso");
});

test("dos cajas venden a la vez los mismos productos", async () => {
  const beto = await newCashier("Beto");
  await openRegister(beto, "Caja 2");
  const other = await newProduct();
  const first = [line(), line({ productId: other })];
  const sell = (ctx: Ctx, lines: typeof first) =>
    charge(ctx, ticket(lines), "232.00", [cash("232")]);
  await Promise.all([
    sell(ana, first),
    sell(beto, [...first].reverse()),
    sell(ana, first),
    sell(beto, [...first].reverse()),
  ]);
  expect(await stock()).toBe(6);
});

test("el código exacto trae un solo producto; el nombre, los parecidos", async () => {
  const { companyId } = a;
  await db.product.update({
    where: { id: product },
    data: { barcode: "750100", sku: "TAZA", name: "Taza azul" },
  });
  const jar = await newProduct({ name: "Tazón 750100", sku: "TAZA-2" });
  expect(await counter.counterProducts(ana, "750100")).toMatchObject({
    exact: true,
    products: [{ id: product }],
  });
  expect(await counter.counterProducts(ana, "taza")).toMatchObject({ exact: true });
  const similar = await counter.counterProducts(ana, "taz");
  expect(similar).toMatchObject({ exact: false });
  expect(similar.products.map((p) => p.id).sort()).toEqual([product, jar].sort());
  await db.product.updateMany({ where: { companyId }, data: { isSold: false } });
  expect((await counter.counterProducts(ana, "750100")).products).toEqual([]);
});

test("el ticket y las pendientes no salen de la empresa", async () => {
  const sold = await charge(ana, ticket(), "116.00", [cash("116")]);
  const parked = ticket();
  await counter.parkSale(ana, ticketSchema.parse(parked));
  const other = await newCompany();
  expect(await counter.getTicket(other, sold.id)).toBeNull();
  expect(await counter.getPending(other, parked.id)).toBeNull();
  expect(await counter.countPending(other)).toBe(0);
  expect(await getSaleValues(other, parked.id)).toBeNull();
});

test("la etiqueta de una báscula encuentra el producto por su clave, con su peso", async () => {
  const { companyId } = ana;
  await db.company.update({ where: { id: companyId }, data: { labelFormat: "20PPPPPKKKKKC" } });
  const product = await db.product.findFirstOrThrow({ where: { companyId, isSold: true } });
  await db.product.update({ where: { id: product.id }, data: { sku: "123" } });
  const found = await Promise.all(
    [..."0123456789"].map((d) => counter.counterProducts(ana, `200012301250${d}`)),
  );
  const read = found.filter((f) => f.label);
  expect(read).toMatchObject([
    { exact: true, label: { quantity: "1.250" }, products: [{ id: product.id }] },
  ]);
  // Sin el formato es un código cualquiera.
  await db.company.update({ where: { id: companyId }, data: { labelFormat: null } });
  const plain = await Promise.all(
    [..."0123456789"].map((d) => counter.counterProducts(ana, `200012301250${d}`)),
  );
  expect(plain.some((f) => f.exact)).toBe(false);
});
