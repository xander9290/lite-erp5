import { randomUUID } from "node:crypto";
import { beforeEach, expect, test } from "vitest";
import type { Ctx } from "@/core/context";
import { db } from "@/core/db";
import { deviceSchema } from "@/modules/devices/schemas";
import * as devices from "@/modules/devices/service";
import { getShift } from "@/modules/pos/queries";
import * as pos from "@/modules/pos/service";
import { catalogSchema, productSchema } from "@/modules/products/schemas";
import * as products from "@/modules/products/service";
import * as bills from "@/modules/sales/bills";
import * as counter from "@/modules/sales/counter";
import * as kitchen from "@/modules/sales/kitchen";
import { getSale } from "@/modules/sales/queries";
import { billTicketSchema, cancelItemsSchema, chargeSchema } from "@/modules/sales/schemas";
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
const pendingIn = async (area: kitchen.Area) => (await kitchen.kitchenOrders(a, area)).pending;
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
  const food = await category("Comida", { area: "KITCHEN" });
  taco = await dish("Taco", "20", await category("Tacos", { parentId: food }));
  beer = await dish("Cerveza", "50", await category("Cervezas", { area: "BAR" }));
  water = await dish("Agua", "15", "");
});

test("el mesero abre la mesa sin turno y cada área recibe solo lo suyo", async () => {
  const first = values([
    line({ productId: taco, quantity: "3", note: "Sin cebolla" }),
    line({ productId: beer }),
    line({ productId: water }),
  ]);
  const { id } = await save(waiter, first);
  const [food] = await pendingIn("KITCHEN");
  expect(food).toMatchObject({ label: "Mesa 2", waiter: "Beto" });
  expect(food.items).toMatchObject([{ name: "Taco", quantity: "3", detail: ["Sin cebolla"] }]);
  expect((await pendingIn("BAR"))[0].items.map((i) => i.name)).toEqual(["Cerveza"]);

  // Solo se envía lo nuevo.
  await save(waiter, await reopen(id, [line({ productId: taco })]));
  const orders = await pendingIn("KITCHEN");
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
  const items = (await pendingIn("KITCHEN"))[0].items;
  expect(items.map((i) => [i.quantity, i.cancelled]).sort()).toEqual([
    ["1", true],
    ["2", false],
  ]);
  await expect(cancel(id, { [sentId]: "2" })).rejects.toThrow("también se cancelará");
  await cancel(id, { [sentId]: "2" }, true);
  expect((await getSale(a, id))!.status).toBe("CANCELLED");
  expect((await bills.billBoard(a)).zones[0].tables[0].bills).toEqual([]);
  // Sigue en pantalla hasta que la cocina se entera.
  const [order] = await pendingIn("KITCHEN");
  await kitchen.setOrderDone(a, order.id, true);
  expect(await pendingIn("KITCHEN")).toEqual([]);
});

test("cambiar a una mesa libre la mueve, y a una ocupada junta las cuentas", async () => {
  const one = await save(waiter, values([line({ productId: taco })]));
  await expect(bills.moveBill(waiter, one.id, table)).rejects.toThrow("ya está en");
  await bills.moveBill(waiter, one.id, other);
  expect((await pendingIn("KITCHEN"))[0].label).toBe("Mesa 10");

  const two = await save(waiter, values([line({ productId: beer }), line({ productId: water })]));
  await expect(bills.moveBill(waiter, two.id, other)).rejects.toThrow("Se juntarán");
  expect((await bills.moveBill(waiter, two.id, other, true)).id).toBe(one.id);
  const joined = (await bills.getBill(a, one.id))!;
  expect(joined).toMatchObject({ total: "$85.00", bill: { guests: "4" } });
  expect(joined.values.lines).toHaveLength(3);
  expect((await pendingIn("BAR"))[0].label).toBe("Mesa 10");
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
  expect(await pendingIn("KITCHEN")).toHaveLength(1);
  expect((await pendingIn("BAR"))[0].items).toHaveLength(1);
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
  expect((await pendingIn("KITCHEN"))[0].label).toBe("Para llevar · Ana");
});

test("una cuenta abierta no se mueve desde Ventas", async () => {
  const { id } = await save(waiter, values([line({ productId: taco })]), false);
  expect(await pendingIn("KITCHEN")).toEqual([]);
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
  const [order] = await pendingIn("KITCHEN");
  await kitchen.setItemReady(a, order.items[0].id, true);
  expect((await pendingIn("KITCHEN"))[0].items.map((i) => i.ready)).toEqual([true, false]);
  await kitchen.setItemReady(a, order.items[1].id, true);
  expect(await pendingIn("KITCHEN")).toEqual([]);
  await kitchen.setOrderDone(a, order.id, false);
  expect((await pendingIn("KITCHEN"))[0].items.map((i) => i.ready)).toEqual([false, false]);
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
  const [order, ...more] = await pendingIn("KITCHEN");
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
          ...{ kitchen: false, bar: false, bill: false, command: "", baud: "9600", active: true },
          ...more,
        }),
      )
    ).id;
  const printerId = await printer("Caja", { bill: true });
  await printer("Cocina", { kitchen: true });
  await printer("Barra", { bar: true });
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

  const item = (await pendingIn("KITCHEN"))[0].items[0];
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
