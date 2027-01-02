import { randomUUID } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { beforeEach, expect, test } from "vitest";
import type { Ctx } from "@/core/context";
import { addDays, today } from "@/core/dates";
import { db } from "@/core/db";
import { deliverySchema } from "@/core/shipping";
import { searchContacts } from "@/modules/contacts/queries";
import { registerDelivery } from "@/modules/contacts/service";
import { deviceSchema } from "@/modules/devices/schemas";
import * as devices from "@/modules/devices/service";
import { getShift } from "@/modules/pos/queries";
import * as pos from "@/modules/pos/service";
import { catalogSchema, productSchema } from "@/modules/products/schemas";
import * as products from "@/modules/products/service";
import * as bills from "@/modules/sales/bills";
import * as counter from "@/modules/sales/counter";
import * as couriers from "@/modules/sales/couriers";
import * as kitchen from "@/modules/sales/kitchen";
import { salesMonitor } from "@/modules/sales/monitor";
import { getSale, saleCustomer } from "@/modules/sales/queries";
import {
  billTicketSchema,
  cancelItemsSchema,
  chargeSchema,
  monitorSchema,
  moveSchema,
} from "@/modules/sales/schemas";
import * as receipts from "@/modules/sales/receipts";
import * as sales from "@/modules/sales/service";
import { newCompany } from "./helpers";

let a: Ctx;
/** Mesero: toma pedidos, sin caja ni precios. */
let waiter: Ctx;
let customerId: string;
let list: string;
let registerId: string;
let table: string;
let other: string;
/** Se preparan en cocina y en barra; el agua no se prepara. */
let taco: string;
let beer: string;
let water: string;

const category = async (name: string, more = {}) =>
  (
    await products.saveCatalog(
      a,
      null,
      catalogSchema.parse({ kind: "categorias", values: { name, active: true, ...more } }),
    )
  ).id;
const newTable = async (name: string) =>
  (await pos.saveTable(a, null, { name, zone: "", position: 0, active: true })).id;
type Line = { productId: string; quantity?: string; note?: string; discount?: string };
type Sent = { id: string; modifiers: []; ready: boolean };
const line = ({ productId, quantity = "1", ...more }: Line) => ({
  ...{ productId, productLabel: "Producto", quantity, source: list },
  ...{ unitPrice: "", discount: "", lotCode: "", ...more },
  sent: undefined as Sent | undefined,
});
type Bill = Partial<{ type: string; tableId: string | null; version: number; name: string }>;
const values = (lines: object[], bill: Bill = {}, id: string = randomUUID()) => ({
  ...{ id, customerId, lines },
  bill: {
    ...{ type: "TABLE", tableId: table, guests: "2", name: "", phone: "", address: "" },
    ...{ version: 0, ...bill },
  },
});
const save = (ctx: Ctx, input: ReturnType<typeof values>, send = true) =>
  bills.saveBill(ctx, billTicketSchema.parse(input), send);
/** La cuenta como la abre la pantalla, con líneas de más. */
const reopen = async (id: string, more: ReturnType<typeof line>[] = []) => {
  const { bill, values: v } = (await bills.getBill(a, id))!;
  return { id, customerId, lines: [...v.lines, ...more], bill };
};
const charge = (ctx: Ctx, input: object, total: string) =>
  counter.chargeSale(
    ctx,
    chargeSchema.parse({
      ...input,
      total,
      payments: [{ method: "CASH", amount: total, reference: "" }],
    }),
  );
const areaId = async (name: string) =>
  (await db.prepArea.findFirstOrThrow({ where: { companyId: a.companyId, name } })).id;
const pendingIn = async (area: string) =>
  (await kitchen.kitchenOrders(a, await areaId(area))).pending;
const cancel = (id: string, quantities: Record<string, string>, confirmed = false) =>
  bills.cancelItems(a, id, cancelItemsSchema.parse({ reason: "Se cayó", quantities }), confirmed);

beforeEach(async () => {
  a = await newCompany();
  const { companyId } = a;
  const user = await db.user.create({
    data: { name: "Beto", email: `${randomUUID()}@example.test` },
  });
  const mine = await db.membership.findFirstOrThrow({ where: { companyId, userId: a.userId } });
  await db.membership.create({ data: { companyId, userId: user.id, roleId: mine.roleId } });
  waiter = { ...a, userId: user.id, permissions: ["pos.order"] };
  const warehouseId = (await db.warehouse.findFirstOrThrow({ where: { companyId } })).id;
  await db.shippingMethod.create({ data: { companyId, name: "Mostrador", type: "IN_STORE" } });
  list = (await db.priceList.create({ data: { companyId, name: "Público", discount: 0 } })).id;
  customerId = (await counter.genericCustomer(a)).id;
  await db.contact.update({ where: { id: customerId }, data: { priceListId: list } });
  registerId = (
    await pos.saveRegister(a, null, {
      ...{ name: "Caja", warehouseId, mode: "RESTAURANT", active: true },
    })
  ).id;
  table = await newTable("Mesa 2");
  other = await newTable("Mesa 10");
  const unitId = (await db.unit.findFirstOrThrow({ where: { companyId, name: "Servicio" } })).id;
  const dish = async (name: string, price: string, categoryId: string) =>
    (
      await products.saveProduct(
        a,
        null,
        productSchema.parse({
          ...{ name, type: "SERVICE", sku: "", barcode: "", unitId, categoryId, price },
          ...{ isSold: true, isPurchased: false, taxIds: [], active: true },
        }),
      )
    ).id;
  const food = await category("Comida");
  taco = await dish("Taco", "20", await category("Tacos", { parentId: food }));
  beer = await dish("Cerveza", "50", await category("Cervezas", { areaId: await areaId("Barra") }));
  water = await dish("Agua", "15", await category("Aguas", { prepared: false }));
});

test("el mesero abre la mesa sin turno y cada área recibe solo lo suyo", async () => {
  const first = values([
    line({ productId: taco, quantity: "3", note: "Sin cebolla" }),
    line({ productId: beer }),
    line({ productId: water }),
  ]);
  const { id } = await save(waiter, first);
  const [food] = await pendingIn("Cocina");
  expect(food).toMatchObject({ label: "Mesa 2", waiter: "Beto" });
  expect(food.items).toMatchObject([{ name: "Taco", quantity: "3", detail: ["Sin cebolla"] }]);
  expect((await pendingIn("Barra"))[0].items.map((i) => i.name)).toEqual(["Cerveza"]);

  // Solo se envía lo nuevo.
  await save(waiter, await reopen(id, [line({ productId: taco })]));
  const orders = await pendingIn("Cocina");
  expect(orders.map((o) => o.items.map((i) => i.quantity))).toEqual([["3"], ["1"]]);
  const board = await bills.billBoard(a);
  expect(board.zones[0].tables.map((t) => [t.name, t.bills[0]?.state])).toEqual([
    ["Mesa 2", "COOKING"],
    ["Mesa 10", undefined],
  ]);
});

test("una mesa tiene una sola cuenta, también si dos la abren a la vez", async () => {
  const results = await Promise.allSettled(
    [1, 2].map(() => save(waiter, values([line({ productId: taco })]))),
  );
  expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
  await expect(save(a, values([line({ productId: taco })]))).rejects.toThrow("cuenta abierta");
  await expect(
    pos.saveTable(a, table, { name: "Mesa 2", zone: "", position: 0, active: false }),
  ).rejects.toThrow("cuenta abierta");
});

test("lo enviado no se edita ni se quita, y no se pisa lo de otro equipo", async () => {
  const { id } = await save(waiter, values([line({ productId: taco, quantity: "2" })]));
  const bill = await reopen(id);
  const [sent] = bill.lines;
  const other = line({ productId: water });
  const edit = (lines: object[]) => save(waiter, { ...bill, lines } as never);
  await expect(edit([{ ...sent, quantity: "1" }])).rejects.toThrow("no se edita");
  await expect(edit([other])).rejects.toThrow("ya se envió");
  await expect(edit([sent, sent])).rejects.toThrow("no se edita");
  await expect(edit([{ ...sent, discount: "50" }])).rejects.toThrow("permiso");
  await edit([{ ...sent, note: "Otra nota" }, other]);
  expect((await reopen(id)).lines[0].note).toBe("");
  await expect(edit([sent])).rejects.toThrow("Otro equipo");
  await expect(bills.cancelBill(waiter, id, true)).rejects.toThrow("Ya se envió");
});

test("cancelar lo enviado baja la cuenta y la cocina lo ve", async () => {
  const { id } = await save(waiter, values([line({ productId: taco, quantity: "3" })]));
  const sentId = (await reopen(id)).lines[0].sent!.id;
  await expect(cancel(id, { [sentId]: "4" })).rejects.toThrow("solo hay 3");
  await cancel(id, { [sentId]: "1" });
  expect((await getSale(a, id))!.total).toBe("$40.00");
  const items = (await pendingIn("Cocina"))[0].items;
  expect(items.map((i) => [i.quantity, i.cancelled]).sort()).toEqual([
    ["1", true],
    ["2", false],
  ]);
  await expect(cancel(id, { [sentId]: "2" })).rejects.toThrow("también se cancelará");
  await cancel(id, { [sentId]: "2" }, true);
  expect((await getSale(a, id))!.status).toBe("CANCELLED");
  expect((await bills.billBoard(a)).zones[0].tables[0].bills).toEqual([]);
  // Sigue en pantalla hasta que la cocina se entera.
  const [order] = await pendingIn("Cocina");
  await kitchen.setOrderDone(a, order.id, true);
  expect(await pendingIn("Cocina")).toEqual([]);
});

test("cambiar a una mesa libre la mueve, y a una ocupada junta las cuentas", async () => {
  const one = await save(waiter, values([line({ productId: taco })]));
  await expect(bills.moveBill(waiter, one.id, table)).rejects.toThrow("ya está en");
  await bills.moveBill(waiter, one.id, other);
  expect((await pendingIn("Cocina"))[0].label).toBe("Mesa 10");

  const two = await save(waiter, values([line({ productId: beer }), line({ productId: water })]));
  await expect(bills.moveBill(waiter, two.id, other)).rejects.toThrow("Se juntarán");
  expect((await bills.moveBill(waiter, two.id, other, true)).id).toBe(one.id);
  const joined = (await bills.getBill(a, one.id))!;
  expect(joined).toMatchObject({ total: "$85.00", bill: { guests: "4" } });
  expect(joined.values.lines).toHaveLength(3);
  expect((await pendingIn("Barra"))[0].label).toBe("Mesa 10");
  expect((await getSale(a, two.id))!).toMatchObject({ status: "CANCELLED", total: "$0.00" });
  // Las cuentas juntas se pueden seguir y guardar.
  await save(waiter, await reopen(one.id, [line({ productId: taco })]));
  expect((await bills.getBill(a, one.id))!.total).toBe("$105.00");
});

test("cobrar pide turno, envía lo que falta y conserva al mesero", async () => {
  const { id } = await save(waiter, values([line({ productId: taco })]));
  const bill = await reopen(id, [line({ productId: beer })]);
  await expect(charge(a, bill, "70.00")).rejects.toThrow("Abre tu turno para cobrar");
  const shift = await pos.openShift(a, { registerId, openingCash: "0" });
  await expect(pos.closeShift(a, shift.id, "0")).rejects.toThrow("Queda 1 cuenta abierta");
  await charge(a, bill, "70.00");
  const ticket = (await counter.getTicket(a, id))!;
  expect(ticket).toMatchObject({ bill: "Mesa 2", waiter: "Beto", cashier: "Admin", paid: true });
  expect(await pendingIn("Cocina")).toHaveLength(1);
  expect((await pendingIn("Barra"))[0].items).toHaveLength(1);
  expect(await db.saleLine.count({ where: { saleId: id, sentId: null } })).toBe(0);
  // La mesa queda libre.
  await save(waiter, values([line({ productId: taco })]));
});

test("para llevar se puede cobrar al pedirla, y lo que pide según su tipo", async () => {
  const parse = (bill: object) =>
    billTicketSchema.safeParse(values([line({ productId: taco })], bill));
  expect(parse({ guests: "" } as never).success).toBe(false);
  expect(parse({ type: "TAKEOUT", tableId: null }).success).toBe(false);
  expect(parse({ type: "DELIVERY", tableId: null, name: "Ana" }).success).toBe(false);
  await pos.openShift(a, { registerId, openingCash: "0" });
  const input = values([line({ productId: taco })], {
    ...{ type: "TAKEOUT", tableId: null, name: "Ana" },
  });
  const { id } = await charge(a, input, "20.00");
  expect((await counter.getTicket(a, id))!.bill).toBe("Para llevar · Ana");
  expect((await pendingIn("Cocina"))[0].label).toBe("Para llevar · Ana");
});

test("una cuenta abierta no se mueve desde Ventas", async () => {
  const { id } = await save(waiter, values([line({ productId: taco })]), false);
  expect(await pendingIn("Cocina")).toEqual([]);
  await expect(sales.confirmSale(a, id, true)).rejects.toThrow("en Cuentas");
  await expect(sales.cancelSale(a, id, true)).rejects.toThrow("en Cuentas");
  await bills.cancelBill(waiter, id, true);
  expect((await getSale(a, id))!.status).toBe("CANCELLED");
});

test("lo ya enviado se cobra aunque su producto se archive", async () => {
  const { id } = await save(waiter, values([line({ productId: taco })]));
  await db.product.update({ where: { id: taco }, data: { active: false } });
  await pos.openShift(a, { registerId, openingCash: "0" });
  await expect(save(waiter, await reopen(id, [line({ productId: taco })]))).rejects.toThrow(
    "archivado",
  );
  await charge(a, await reopen(id), "20.00");
});

test("la cocina marca por platillo, regresa una comanda y es de su sucursal", async () => {
  await save(
    waiter,
    values([line({ productId: taco }), line({ productId: taco, note: "Sin sal" })]),
  );
  const [order] = await pendingIn("Cocina");
  await kitchen.setItemReady(a, order.items[0].id, true);
  expect((await pendingIn("Cocina"))[0].items.map((i) => i.ready)).toEqual([true, false]);
  await kitchen.setItemReady(a, order.items[1].id, true);
  expect(await pendingIn("Cocina")).toEqual([]);
  await kitchen.setOrderDone(a, order.id, false);
  expect((await pendingIn("Cocina"))[0].items.map((i) => i.ready)).toEqual([false, false]);
  const b = await newCompany();
  await expect(kitchen.setOrderDone(b, order.id, true)).rejects.toThrow("no existe");
  await expect(kitchen.setOrderDone({ ...a, branchIds: [] }, order.id, true)).rejects.toThrow(
    "no existe",
  );
});

/** Cantidades por posición de línea. */
const split = async (id: string, ...quantities: string[]) => {
  const { receipt } = (await bills.getBill(a, id))!;
  return bills.splitBill(waiter, id, {
    quantities: Object.fromEntries(quantities.map((q, i) => [receipt[i].id, q])),
  });
};
const pay = (input: object, total: string, payments: object[]) =>
  counter.chargeSale(
    a,
    chargeSchema.parse({
      ...{ ...input, total },
      payments: payments.map((p) => ({ reference: "", ...p })),
    }),
  );

test("dividir por productos abre otra cuenta en la mesa, con lo enviado, y se pueden juntar", async () => {
  const { id } = await save(
    waiter,
    values([line({ productId: taco, quantity: "3" }), line({ productId: beer })]),
  );
  await save(waiter, await reopen(id, [line({ productId: water })]), false);
  await expect(split(id)).rejects.toThrow("Escribe qué pasa");
  await expect(split(id, "4")).rejects.toThrow("solo hay 3");
  await expect(split(id, "3", "1", "1")).rejects.toThrow("Deja al menos un producto");
  const old = (await bills.getBill(a, id))!;
  const other = await split(id, "1", "1");
  const two = (await bills.getBill(a, other.id))!;
  expect(two).toMatchObject({
    ...{ label: "Mesa 2 · cuenta 2", waiter: "Beto", total: "$70.00" },
    bill: { guests: "1" },
  });
  expect(two.folio).not.toBe(old.folio);
  expect(two.values.lines.map((l) => !!l.sent)).toEqual([true, true]);
  expect((await bills.getBill(a, id))!).toMatchObject({
    ...{ label: "Mesa 2", total: "$55.00", bill: { guests: "1" } },
  });
  // La cocina sigue viendo una comanda con los tres.
  const [order, ...more] = await pendingIn("Cocina");
  expect(more).toEqual([]);
  expect([order.label, ...order.items.map((i) => i.quantity).sort()]).toEqual(["Mesa 2", "1", "2"]);
  expect((await bills.billBoard(a)).zones[0].tables[0].bills.map((b) => b.label)).toEqual([
    "Mesa 2",
    "Mesa 2 · cuenta 2",
  ]);
  // Una pantalla que se quedó abierta no pisa la división.
  await expect(
    save(waiter, { id, customerId, lines: old.values.lines, bill: old.bill } as never),
  ).rejects.toThrow("Otro equipo");
  expect((await bills.getBill(a, (await split(id, "1")).id))!.label).toBe("Mesa 2 · cuenta 3");

  await expect(bills.moveBill(waiter, other.id, table)).rejects.toThrow("Se juntarán");
  expect((await bills.moveBill(waiter, other.id, table, true)).id).toBe(id);
  expect((await bills.getBill(a, id))!.total).toBe("$105.00");
});

test("cada parte se cobra y se cancela por separado, y la mesa se libera con la última", async () => {
  const { id } = await save(waiter, values([line({ productId: taco, quantity: "3" })]));
  const other = await split(id, "1");
  await pos.openShift(a, { registerId, openingCash: "0" });
  await charge(a, await reopen(other.id), "20.00");
  expect((await counter.getTicket(a, other.id))!.bill).toBe("Mesa 2 · cuenta 2");
  expect(await bills.getTable(a, table)).toMatchObject({ billId: id });
  await expect(save(waiter, values([line({ productId: taco })]))).rejects.toThrow("cuenta abierta");
  await cancel(id, { [(await reopen(id)).lines[0].sent!.id]: "1" });
  await charge(a, await reopen(id), "20.00");
  expect(await bills.getTable(a, table)).toMatchObject({ billId: undefined });
});

test("en partes iguales es una venta con varios pagos, y la propina va aparte", async () => {
  const input = values([line({ productId: taco, quantity: "5" })]);
  const shift = await pos.openShift(a, { registerId, openingCash: "0" });
  const card = { method: "CREDIT_CARD", amount: "60.00", tip: "10" };
  const debit = { method: "DEBIT_CARD", amount: "10" };
  await expect(pay(input, "100.00", [{ ...debit, tip: "20" }])).rejects.toThrow("no puede pasar");
  await expect(
    pay(input, "100.00", [card, { method: "CASH", amount: "60", tip: "15" }]),
  ).rejects.toThrow("Faltan $5.00");
  const { id } = await pay(input, "100.00", [card, { method: "CASH", amount: "100", tip: "15" }]);
  const sale = await db.sale.findUniqueOrThrow({
    where: { id },
    include: { payments: true, tips: true },
  });
  expect([sale.total, sale.balance, ...sale.payments.map((p) => p.amount)].map(Number)).toEqual([
    100, 0, 50, 50,
  ]);
  const ticket = await counter.getTicket(a, id);
  expect(ticket).toMatchObject({ total: "$100.00", tip: "$25.00", change: "$35.00" });
  expect(ticket!.payments).toEqual([
    { name: "Tarjeta de crédito", amount: "$60.00" },
    { name: "Efectivo", amount: "$100.00" },
  ]);
  // Solo la propina en efectivo, con cambio.
  const next = await pay(values([line({ productId: taco })]), "20.00", [
    { ...debit, amount: "20" },
    { method: "CASH", amount: "50", tip: "5" },
  ]);
  expect(await counter.getTicket(a, next.id)).toMatchObject({ tip: "$5.00", change: "$45.00" });
  const { expected } = await pos.shiftCash(db, shift);
  expect(Number(expected)).toBe(70);
});

test("la propina es del mesero, se entrega como retiro y sale en el corte", async () => {
  const { id } = await save(waiter, values([line({ productId: taco, quantity: "5" })]));
  const shift = await pos.openShift(a, { registerId, openingCash: "0" });
  await pay(await reopen(id), "100.00", [
    { method: "CREDIT_CARD", amount: "90", tip: "30" },
    { method: "CASH", amount: "50", tip: "10" },
  ]);
  const view = async () => (await getShift(a, shift.id))!;
  const [beto] = (await view()).waiters;
  expect(beto).toMatchObject({ name: "Beto", total: "$40.00", left: "$40.00" });
  const cashier = { ...a, permissions: ["pos.use"] };
  await expect(pos.payTips(cashier, shift.id, beto.id, true)).rejects.toThrow("supervisa");
  await expect(pos.payTips(a, shift.id, beto.id)).rejects.toThrow("Entrega $40.00 en efectivo");
  await pos.payTips(a, shift.id, beto.id, true);
  await expect(pos.payTips(a, shift.id, beto.id, true)).rejects.toThrow("Ya no tiene");
  const tip = (await view()).tips.find((t) => t.amount === "$30.00")!;
  await expect(pos.cancelTip(a, tip.id, true)).rejects.toThrow("Ya se entregó");

  // Anular el retiro la regresa a lo pendiente; una mal escrita se anula.
  const { moves } = await view();
  expect(moves).toMatchObject([{ type: "Retiro", reason: "Propinas de Beto", amount: "$40.00" }]);
  await pos.cancelCashMove(a, moves[0].id, true);
  await pos.cancelTip(a, tip.id, true);
  expect((await view()).waiters).toMatchObject([{ total: "$10.00", left: "$10.00" }]);
  await expect(pos.closeShift(a, shift.id, "50")).rejects.toThrow("propinas sin entregar");
  await pos.payTips(a, shift.id, beto.id, true);
  await pos.closeShift(a, shift.id, "40", true);
  const closed = await view();
  expect(closed.waiters).toMatchObject([{ paid: "$10.00", left: "$0.00", isPaid: true }]);
  expect(Object.fromEntries(closed.summary!.map((s) => [s.name, s.amount]))).toMatchObject({
    ...{ "Cobros en efectivo": "$40.00", "Propinas en efectivo": "$10.00" },
    ...{ "Debe haber": "$40.00", Diferencia: "Cuadra" },
  });
  await expect(pos.cancelTip(a, tip.id, true)).rejects.toThrow("cerrado");
});

/** Caja, cocina y barra con impresora; devuelve lo que espera en cada una, en orden. */
async function withPrinters() {
  const { companyId } = a;
  const bridge = await devices.saveBridge(a, null, { name: "Local", active: true });
  const printer = async (name: string, more = {}) =>
    (
      await devices.saveDevice(
        a,
        null,
        deviceSchema.parse({
          ...{ name, bridgeId: bridge.id, type: "PRINTER", address: "10.0.0.5", columns: "48" },
          ...{ areaIds: [], printsBills: false, command: "", baud: "9600", active: true },
          ...more,
        }),
      )
    ).id;
  const printerId = await printer("Caja", { printsBills: true });
  await printer("Cocina", { areaIds: [await areaId("Cocina")] });
  await printer("Barra", { areaIds: [await areaId("Barra")] });
  const register = await db.register.findUniqueOrThrow({ where: { id: registerId } });
  await pos.saveRegister(a, registerId, {
    ...{ name: register.name, warehouseId: register.warehouseId, mode: register.mode },
    ...{ active: true, printerId, hasDrawer: true },
  });
  return async () => {
    const jobs = await db.deviceJob.findMany({
      where: { companyId, status: "PENDING" },
      include: { device: true },
      orderBy: { createdAt: "asc" },
    });
    await db.deviceJob.deleteMany({ where: { companyId } });
    return jobs.map((j) => ({
      on: `${j.device.name}: ${j.type}`,
      text: Buffer.from(j.data!).toString("latin1"),
    }));
  };
}

test("con impresoras: la comanda sale en su área, la cuenta y el ticket en la caja, y el cajón con efectivo", async () => {
  const printed = await withPrinters();
  const { id } = await save(
    waiter,
    values([
      line({ productId: taco, quantity: "3", note: "Sin cebolla" }),
      line({ productId: beer }),
    ]),
  );
  const orders = await printed();
  expect(orders.map((j) => j.on).sort()).toEqual(["Barra: PRINT", "Cocina: PRINT"]);
  const food = orders.find((j) => j.on.startsWith("Cocina"))!;
  for (const part of ["Mesa 2", "Beto", "2 personas", "3 Taco", "- Sin cebolla"])
    expect(food.text).toContain(part);
  expect(food.text).not.toContain("Cerveza");

  const item = (await pendingIn("Cocina"))[0].items[0];
  await cancel(id, { [item.id]: "1" });
  const [gone] = await printed();
  expect(gone.on).toBe("Cocina: PRINT");
  for (const part of ["CANCELADO", "1 Taco", "cay"]) expect(gone.text).toContain(part);

  await receipts.printBill(waiter, id);
  const [bill] = await printed();
  expect(bill.on).toBe("Caja: PRINT");
  for (const part of ["CUENTA POR PAGAR", "$90.00"]) expect(bill.text).toContain(part);

  await pos.openShift(a, { registerId, openingCash: "0" });
  await charge(a, await reopen(id), "90.00");
  const sold = await printed();
  expect(sold.map((j) => j.on)).toEqual(["Caja: DRAWER", "Caja: PRINT"]);
  expect(sold[1].text).toContain("TOTAL");
  expect(sold[1].text).not.toContain("COPIA");
  await receipts.printTicket(a, id);
  expect((await printed())[0].text).toContain("COPIA");

  // Con tarjeta el cajón no se abre.
  const next = values([line({ productId: taco })]);
  await counter.chargeSale(
    a,
    chargeSchema.parse({
      ...{ ...next, total: "20.00" },
      payments: [{ method: "DEBIT_CARD", amount: "20.00", reference: "" }],
    }),
  );
  expect((await printed()).map((j) => j.on).sort()).toEqual(["Caja: PRINT", "Cocina: PRINT"]);
});

test("registrar a un cliente a domicilio, otro domicilio y su cuenta", async () => {
  const entry = { customerId: "", name: "Ana López", phone: "33 1234 5678", street: "Roble 20" };
  const place = (more = {}) =>
    deliverySchema.parse({ ...entry, neighborhood: "", reference: "portón verde", ...more });
  // El mesero lo registra sin permiso de Contactos.
  const { id: ana } = await registerDelivery(waiter, place());
  const found = async () => (await saleCustomer(a, ana))!;
  const { priceListId } = await db.contact.findFirstOrThrow({
    where: { companyId: a.companyId, isGeneric: true },
  });
  expect(await found()).toMatchObject({
    ...{ name: "Ana López", phone: "+523312345678", priceListId, isGeneric: false },
    places: ["Roble 20, portón verde"],
  });
  for (const q of ["1234 56", "ana"])
    expect(await searchContacts(a, q, "isCustomer")).toEqual([
      { value: ana, label: "Ana López · +52 33 1234 5678" },
    ]);

  // Mismo teléfono: avisa y deja continuar.
  await expect(registerDelivery(a, place({ name: "Luis" }))).rejects.toThrow("Ana López ya tiene");
  await registerDelivery(a, place({ name: "Luis" }), true);

  const more = { customerId: ana, name: "", phone: "", street: "Pino 3", neighborhood: "Centro" };
  await registerDelivery(a, place({ ...more, reference: "" }));
  const { places } = await found();
  expect(places).toEqual(["Roble 20, portón verde", "Pino 3, Centro"]);

  const input = values([line({ productId: taco })], { type: "DELIVERY", tableId: null });
  const bill = { ...input.bill, name: "Ana López", phone: "33 1234 5678", address: places[1] };
  const { id } = await save(waiter, { ...input, customerId: ana, bill });
  const { facts } = (await receipts.billReceipt(a, id))!;
  expect(facts).toContainEqual(["Teléfono", "+52 33 1234 5678"]);
  expect(facts).toContainEqual(["Entregar en", "Pino 3, Centro"]);
});

test("qué no se registra a domicilio", async () => {
  const entry = { customerId: "", name: "Ana", phone: "", street: "Roble 20" };
  const parse = (more = {}) =>
    deliverySchema.parse({ ...entry, neighborhood: "", reference: "", ...more });
  expect(() => parse()).toThrow("Escribe el teléfono");
  expect(() => parse({ phone: "3312345678", name: "" })).toThrow("Escribe un nombre");
  const generic = await counter.genericCustomer(a);
  await expect(registerDelivery(a, parse({ customerId: generic.id }))).rejects.toThrow("no existe");
  const { id } = await registerDelivery(a, parse({ phone: "3312345678" }));
  await expect(registerDelivery(await newCompany(), parse({ customerId: id }))).rejects.toThrow(
    "no existe",
  );
});

const toHome = async (name: string, lines: object[], send = true) =>
  (
    await save(
      waiter,
      values(lines, {
        ...{ type: "DELIVERY", tableId: null, name, address: "Roble 20" },
      } as Bill),
      send,
    )
  ).id;
const newDriver = async (name: string) =>
  (await db.driver.create({ data: { companyId: a.companyId, name } })).id;
const ready = async () => {
  for (const o of await pendingIn("Cocina")) await kitchen.setOrderDone(a, o.id, true);
};
const names = (cards: { name: string }[]) => cards.map((c) => c.name);

test("el repartidor sale con varias cuentas y al regresar se cobran juntas en efectivo", async () => {
  const printed = await withPrinters();
  const driverId = await newDriver("Chuy");
  const ana = await toHome("Ana", [line({ productId: taco, quantity: "3" })]);
  const luis = await toHome("Luis", [line({ productId: water })]);
  const eva = await toHome("Eva", [line({ productId: taco })]);
  await expect(couriers.sendOut(waiter, { driverId, ids: [ana, luis] })).rejects.toThrow(
    "La cocina aún no marca listo: A domicilio · Ana.",
  );
  // El aviso no deja salir a nadie.
  expect(names((await couriers.deliveryBoard(a)).waiting)).toEqual(["Ana", "Luis", "Eva"]);
  await ready();
  await couriers.sendOut(waiter, { driverId, ids: [ana, luis] });
  const board = await couriers.deliveryBoard(a);
  expect(names(board.waiting)).toEqual(["Eva"]);
  expect(board.couriers).toMatchObject([{ name: "Chuy", total: "$75.00" }]);
  expect(board.couriers[0].cards).toMatchObject([
    { name: "Ana", state: "ON_ROUTE", minutesOut: 0 },
    { name: "Luis", state: "ON_ROUTE" },
  ]);
  await expect(couriers.sendOut(waiter, { driverId, ids: [ana] })).rejects.toThrow("ya salió");
  await expect(save(waiter, await reopen(ana, [line({ productId: taco })]))).rejects.toThrow(
    "Chuy ya lleva esta cuenta",
  );

  const settle = (total: string, confirmed = false) =>
    couriers.settleCourier(a, { driverId, total }, confirmed);
  await expect(settle("75.00")).rejects.toThrow("Abre tu turno");
  const shift = await pos.openShift(a, { registerId, openingCash: "0" });
  await printed();
  await expect(settle("60.00", true)).rejects.toThrow("ahora son $75.00");
  await expect(settle("75.00")).rejects.toThrow("Chuy entrega $75.00 en efectivo");
  expect((await couriers.deliveryBoard(a)).couriers).toHaveLength(1);
  await settle("75.00", true);
  expect((await couriers.deliveryBoard(a)).couriers).toEqual([]);
  for (const id of [ana, luis])
    expect(await counter.getTicket(a, id)).toMatchObject({ waiter: "Beto", paid: true });
  const payments = await db.payment.findMany({ where: { shiftId: shift.id } });
  expect(payments.map((p) => `${p.method} ${p.amount}`).sort()).toEqual(["CASH 15", "CASH 60"]);
  // El cajón se abre una sola vez, sin tickets.
  expect((await printed()).map((j) => j.on)).toEqual(["Caja: DRAWER"]);
  await expect(settle("75.00", true)).rejects.toThrow("ya no lleva cuentas");
  expect(await db.bill.findUnique({ where: { saleId: eva } })).toMatchObject({ leftAt: null });
});

test("qué no sale, y lo no entregado vuelve a esperar", async () => {
  const driverId = await newDriver("Chuy");
  const unsent = await toHome("Ana", [line({ productId: taco })], false);
  const send = (ids: string[], who = a, id = driverId) =>
    couriers.sendOut(who, { driverId: id, ids }, true);
  await expect(send([unsent])).rejects.toThrow("sin enviar a la cocina");
  const { id: atTable } = await save(waiter, values([line({ productId: water })]));
  await expect(send([atTable])).rejects.toThrow("no es a domicilio");
  const id = await toHome("Luis", [line({ productId: water }), line({ productId: beer })]);
  await expect(send([id], a, "otro")).rejects.toThrow("no existe o está archivado");
  const stranger = await newCompany();
  await expect(send([id], stranger)).rejects.toThrow("no existe");

  await send([id]);
  // Lo que se divide en el camino lo sigue llevando él.
  const lineId = (await db.saleLine.findFirstOrThrow({ where: { saleId: id, productId: beer } }))
    .id;
  await bills.splitBill(a, id, { quantities: { [lineId]: "1" } });
  const [chuy] = (await couriers.deliveryBoard(a)).couriers;
  expect(chuy).toMatchObject({ total: "$65.00" });
  expect(chuy.cards).toHaveLength(2);

  await expect(couriers.undoSendOut(a, id)).rejects.toThrow("Vuelve a las que esperan");
  await couriers.undoSendOut(a, id, true);
  await expect(couriers.undoSendOut(a, id, true)).rejects.toThrow("no ha salido");
  const board = await couriers.deliveryBoard(a);
  expect(names(board.waiting)).toEqual(["Ana", "Luis"]);
  expect(board.couriers).toMatchObject([{ total: "$50.00" }]);

  // En una mesa ya no es de un repartidor.
  await send([id]);
  await bills.moveBill(a, id, other);
  expect(await db.bill.findUnique({ where: { saleId: id } })).toMatchObject({
    ...{ driverId: null, leftAt: null },
  });
});

test("el monitor suma las ventas de caja por pago, servicio y repartidor, y pide la clave", async () => {
  const membership = await db.membership.findFirstOrThrow({
    where: { companyId: a.companyId, userId: a.userId },
  });
  const look = (more: object = {}) =>
    salesMonitor(a, monitorSchema.parse({ day: today(), shiftId: "", key: "4071", ...more }));
  await expect(look()).rejects.toThrow("Primero crea tu clave");
  await db.supervisorKey.create({
    data: { membershipId: membership.id, companyId: a.companyId, hash: await hashPassword("4071") },
  });
  await expect(look({ key: "1111" })).rejects.toThrow("La clave no es correcta");
  expect(await look()).toMatchObject({ count: 0, total: "$0.00", services: [], couriers: [] });

  const shift = await pos.openShift(a, { registerId, openingCash: "0" });
  // Mesa: 60, con 10 de propina en tarjeta.
  const atTable = (await save(waiter, values([line({ productId: taco, quantity: "3" })]))).id;
  await counter.chargeSale(
    a,
    chargeSchema.parse({
      ...{ ...(await reopen(atTable)), total: "60.00" },
      payments: [{ method: "DEBIT_CARD", amount: "70.00", tip: "10.00", reference: "" }],
    }),
  );
  // Mostrador: 100, y se devuelve la mitad.
  const direct = {
    id: randomUUID(),
    customerId,
    lines: [line({ productId: beer, quantity: "2" })],
  };
  await charge(a, direct, "100.00");
  const { id: lineId } = await db.saleLine.findFirstOrThrow({ where: { saleId: direct.id } });
  await counter.returnTicket(
    a,
    direct.id,
    {
      ...{ shiftId: shift.id, method: "CASH", reference: "", reason: "Tibia" },
      quantities: { [lineId]: "1" },
    },
    true,
  );
  // Cancelada: no cuenta. Abierta: tampoco.
  const wrong = { id: randomUUID(), customerId, lines: [line({ productId: water })] };
  await charge(a, wrong, "15.00");
  await db.sale.update({ where: { id: wrong.id }, data: { status: "CANCELLED" } });
  await save(waiter, values([line({ productId: water })]));
  // A domicilio: 15 y 20 con el mismo repartidor.
  const driverId = await newDriver("Chuy");
  const ids = [
    await toHome("Ana", [line({ productId: water })]),
    await toHome("Luis", [line({ productId: taco })]),
  ];
  await couriers.sendOut(a, { driverId, ids }, true);
  await couriers.settleCourier(a, { driverId, total: "35.00" }, true);

  const expected = {
    ...{ count: 4, total: "$145.00", returned: "$50.00", tips: "$10.00" },
    methods: [
      { name: "Efectivo", amount: "$85.00" },
      { name: "Tarjeta de débito", amount: "$60.00" },
    ],
    services: [
      { name: "Comedor", count: 1, total: "$60.00" },
      { name: "Mostrador", count: 1, total: "$50.00" },
      { name: "A domicilio", count: 2, total: "$35.00" },
    ],
    couriers: [{ name: "Chuy", count: 2, total: "$35.00" }],
  };
  // Un retiro anulado no cuenta, ni una entrada.
  const move = (amount: string, type: "IN" | "OUT", reason: string) =>
    pos.addCashMove(a, shift.id, { type, amount, reason });
  await move("30", "OUT", "Hielo");
  await move("5", "IN", "Cambio");
  const undone = await move("7", "OUT", "Error");
  await pos.cancelCashMove(a, undone.id, true);
  Object.assign(expected, {
    open: { total: "$15.00", services: [{ name: "Comedor", count: 1, total: "$15.00" }] },
    withdrawals: {
      total: "$30.00",
      rows: [{ reason: "Hielo", register: "Caja", amount: "$30.00" }],
    },
  });
  expect(await look()).toMatchObject(expected);
  expect(await look({ shiftId: shift.id })).toMatchObject(expected);
  expect(await look({ day: addDays(today(), -1) })).toMatchObject({
    ...{ count: 0, open: false, withdrawals: { total: "$0.00", rows: [] } },
  });
  expect(await look({ shiftId: "otro" })).toMatchObject({ count: 0 });
  // Cada quien ve la sucursal donde está.
  const branch = await db.branch.create({
    data: { companyId: a.companyId, name: "Norte", code: "NTE" },
  });
  expect(
    await salesMonitor(
      { ...a, branchId: branch.id },
      { day: today(), shiftId: shift.id, key: "4071" },
    ),
  ).toMatchObject({ count: 0 });
});

test("un área nueva recibe lo suyo, y lo que no tiene área va a la primera", async () => {
  const area = (values: object, id: string | null = null) =>
    products.saveCatalog(a, id, catalogSchema.parse({ kind: "areas", values }));
  const desserts = { name: "Postres", position: "3", active: true };
  const { id: dessertsId } = await area(desserts);
  const sweets = await category("Dulces", { areaId: dessertsId });
  await db.product.update({ where: { id: taco }, data: { categoryId: null } });
  await db.product.update({
    where: { id: beer },
    data: { categoryId: await category("Flanes", { parentId: sweets }) },
  });
  const { id } = await save(
    waiter,
    values([taco, beer, water].map((productId) => line({ productId }))),
  );
  expect((await pendingIn("Cocina"))[0].items.map((i) => i.name)).toEqual(["Taco"]);
  const [order] = await pendingIn("Postres");
  expect(order.items.map((i) => i.name)).toEqual(["Cerveza"]);

  // La vista rápida dice en qué va cada cosa.
  await kitchen.setOrderDone(a, order.id, true);
  const card = (await bills.billBoard(a)).zones.flatMap((z) => z.tables.flatMap((t) => t.bills))[0];
  expect(card).toMatchObject({ id, isSent: true });
  expect(card.items.map((i) => [i.name, i.state])).toEqual([
    ["Taco", "COOKING"],
    ["Cerveza", "READY"],
    ["Agua", null],
  ]);

  const archive = (areaId: string, name: string) =>
    area({ name, position: "1", active: false }, areaId);
  await expect(archive(dessertsId, "Postres")).rejects.toThrow("La usa la categoría Dulces");
  await expect(archive(await areaId("Cocina"), "Cocina")).rejects.toThrow("comandas pendientes");
  await db.category.updateMany({
    where: { companyId: a.companyId, name: "Cervezas" },
    data: { areaId: null },
  });
  await archive(await areaId("Barra"), "Barra");
  for (const o of await pendingIn("Cocina")) await kitchen.setOrderDone(a, o.id, true);
  await archive(await areaId("Cocina"), "Cocina");
  await db.category.updateMany({ where: { companyId: a.companyId }, data: { areaId: null } });
  await expect(archive(dessertsId, "Postres")).rejects.toThrow("al menos un área");
  await expect(category("Ajena", { areaId: "otra" })).rejects.toThrow("El área no existe");
});

test("las órdenes se numeran por sucursal y se reinician con el primer turno", async () => {
  const number = async (id: string) =>
    (await db.sale.findUniqueOrThrow({ where: { id } })).orderNumber;
  const open = (tableId: string, ctx = waiter) =>
    save(ctx, values([line({ productId: taco })], { tableId }));
  const first = await pos.openShift(a, { registerId, openingCash: "0" });
  const one = await open(table);
  const two = await open(other);
  expect([await number(one.id), await number(two.id)]).toEqual([1, 2]);
  // Guardarla de nuevo no le cambia el número, y una venta directa lleva el siguiente.
  await save(waiter, await reopen(one.id, [line({ productId: beer })]));
  expect(await number(one.id)).toBe(1);
  const direct = { id: randomUUID(), customerId, lines: [line({ productId: taco })] };
  await charge(a, direct, "20.00");
  expect(await number(direct.id)).toBe(3);
  expect((await counter.getTicket(a, direct.id))!.order).toBe("Orden 3");
  expect((await pendingIn("Cocina")).map((o) => o.order)).toEqual([
    "Orden 1",
    "Orden 2",
    "Orden 3",
  ]);

  // Otra caja abierta comparte la cuenta; una miscelánea no la reinicia.
  const warehouseId = (await db.warehouse.findFirstOrThrow({ where: { companyId: a.companyId } }))
    .id;
  const register = async (name: string, mode: "RESTAURANT" | "STORE") =>
    (await pos.saveRegister(a, null, { name, warehouseId, mode, active: true })).id;
  const cashier: Ctx = { ...a, userId: waiter.userId };
  const second = await pos.openShift(cashier, {
    registerId: await register("Caja 2", "RESTAURANT"),
    openingCash: "0",
  });
  const [takeout, later] = [
    await save(
      waiter,
      values([line({ productId: taco })], { type: "TAKEOUT", tableId: null, name: "Ana" }),
    ),
    await save(
      waiter,
      values([line({ productId: taco })], { type: "TAKEOUT", tableId: null, name: "Eva" }),
    ),
  ];
  expect([await number(takeout.id), await number(later.id)]).toEqual([4, 5]);

  await pos.closeShift(a, first.id, "20.00", true);
  await pos.closeShift(cashier, second.id, "0", true);
  await pos.openShift(a, { registerId, openingCash: "0" });
  // Vuelve a empezar, sin repetir las que siguen abiertas: 1, 2, 4 y 5.
  const next = await save(
    waiter,
    values([line({ productId: taco })], { type: "TAKEOUT", tableId: null, name: "Leo" }),
  );
  expect(await number(next.id)).toBe(3);
});

test("una cuenta cambia entre mesa, para llevar y a domicilio", async () => {
  const change = (id: string, to: object) =>
    bills.changeService(
      waiter,
      id,
      moveSchema.parse({ ...{ tableId: "", guests: "", name: "", phone: "", address: "" }, ...to }),
    );
  const { id } = await save(waiter, values([line({ productId: taco, quantity: "3" })]));
  const bill = () => db.bill.findUniqueOrThrow({ where: { saleId: id } });
  await change(id, { type: "TAKEOUT", name: "Ana", phone: "3312345678" });
  expect(await bill()).toMatchObject({ type: "TAKEOUT", tableId: null, guests: null, name: "Ana" });
  // La mesa queda libre y la cocina ve el cambio, sin otra comanda.
  expect((await bills.getTable(a, table))!.billId).toBeUndefined();
  expect((await pendingIn("Cocina")).map((o) => o.label)).toEqual(["Para llevar · Ana"]);
  await expect(change(id, { type: "TAKEOUT", name: "Ana" })).rejects.toThrow("ya es para llevar");

  expect(() =>
    moveSchema.parse({
      type: "DELIVERY",
      tableId: "",
      guests: "",
      name: "Ana",
      phone: "",
      address: "",
    }),
  ).toThrow("dirección");
  await change(id, { type: "DELIVERY", name: "Ana", address: "Roble 5" });
  expect((await couriers.deliveryBoard(a)).waiting).toMatchObject([
    { name: "Ana", address: "Roble 5" },
  ]);
  const driverId = await newDriver("Chuy");
  await couriers.sendOut(a, { driverId, ids: [id] }, true);
  await expect(change(id, { type: "TAKEOUT", name: "Ana" })).rejects.toThrow("repartidor");
  await couriers.undoSendOut(a, id, true);

  await change(id, { type: "TABLE", tableId: other, guests: "4" });
  expect(await bill()).toMatchObject({ type: "TABLE", tableId: other, guests: 4 });
});

test("la cuenta muestra cuánto de lo enviado ya está listo", async () => {
  const { id } = await save(
    waiter,
    values([
      line({ productId: taco, quantity: "3" }),
      line({ productId: beer }),
      line({ productId: water }),
    ]),
  );
  const progress = async () => (await bills.getBill(a, id))!.progress;
  expect(await progress()).toEqual({ ready: "0", total: "4", percent: 0 });
  await kitchen.setOrderDone(a, (await pendingIn("Cocina"))[0].id, true);
  expect(await progress()).toEqual({ ready: "3", total: "4", percent: 75 });
  await kitchen.setOrderDone(a, (await pendingIn("Barra"))[0].id, true);
  expect((await progress())!.percent).toBe(100);
  const unsent = await save(a, values([line({ productId: taco })], { tableId: other }), false);
  expect((await bills.getBill(a, unsent.id))!.progress).toBeNull();
});
