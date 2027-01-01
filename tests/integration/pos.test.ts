import { randomUUID } from "node:crypto";
import { beforeEach, expect, test } from "vitest";
import type { Ctx } from "@/core/context";
import { dayOf, today } from "@/core/dates";
import { db } from "@/core/db";
import { myMembershipId } from "@/modules/admin/queries";
import * as queries from "@/modules/pos/queries";
import { cashMoveSchema } from "@/modules/pos/schemas";
import * as service from "@/modules/pos/service";
import { paymentSchema } from "@/modules/sales/schemas";
import * as sales from "@/modules/sales/service";
import { newCompany } from "./helpers";

/** Supervisa. */
let a: Ctx;
/** Solo usa la caja. */
let ana: Ctx;
let warehouseId: string;
let register: string;

const newCashier = async (name: string): Promise<Ctx> => {
  const { companyId } = a;
  const user = await db.user.create({ data: { name, email: `${randomUUID()}@example.test` } });
  const role = await db.role.findFirstOrThrow({ where: { companyId } });
  await db.membership.create({ data: { companyId, userId: user.id, roleId: role.id } });
  return { ...a, userId: user.id, permissions: ["pos.use", "sale.collect"] };
};
const newRegister = async (name: string) =>
  (await service.saveRegister(a, null, { name, warehouseId, mode: "STORE", active: true })).id;
const open = (ctx: Ctx, registerId = register, openingCash = "500") =>
  service.openShift(ctx, { registerId, openingCash });
const move = (ctx: Ctx, shiftId: string, type: "IN" | "OUT", amount: string) =>
  service.addCashMove(ctx, shiftId, cashMoveSchema.parse({ type, amount, reason: "Cambio" }));
const payment = (amount: string, method = "CASH", date = today()) =>
  paymentSchema.parse({ amount, date, method, reference: "" });
const amounts = async (ctx: Ctx, id: string) =>
  Object.fromEntries(
    (await queries.getShift(ctx, id))!.summary!.map(({ name, amount }) => [name, amount]),
  );
const list = (estado = "") => ({ q: "", page: 1, filters: { estado } });

/** Venta confirmada que debe `balance`. */
async function newSale(balance = "1000") {
  const { companyId } = a;
  const { id: customerId } = await db.contact.create({ data: { companyId, name: "Cliente" } });
  const me = await myMembershipId(a);
  const { id } = await db.sale.create({
    data: {
      ...{ companyId, customerId, customerName: "Cliente", warehouseId, folio: randomUUID() },
      ...{ salespersonId: me, attendedById: me, status: "CONFIRMED", date: new Date() },
      ...{ subtotal: balance, total: balance, balance },
    },
  });
  return id;
}

beforeEach(async () => {
  a = await newCompany();
  warehouseId = (await db.warehouse.findFirstOrThrow({ where: { companyId: a.companyId } })).id;
  register = await newRegister("Caja 1");
  ana = await newCashier("Ana");
});

test("un turno abierto por caja y uno por cajero", async () => {
  const shift = await open(ana);
  expect(shift.folio).toMatch(/\/TUR\/00001$/);
  await expect(open(a)).rejects.toThrow("Caja 1 ya tiene un turno abierto, de Ana.");
  const second = await newRegister("Caja 2");
  await expect(open(ana, second)).rejects.toThrow(`Ya tienes abierto el turno ${shift.folio}`);
  expect((await queries.freeRegisters(a)).map((r) => r.label)).toEqual(["Caja 2"]);
  const third = await newRegister("Caja 3");
  const results = await Promise.allSettled([open(a, second), open(a, third)]);
  expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
});

test("dos cajeros no abren la misma caja a la vez", async () => {
  const beto = await newCashier("Beto");
  const results = await Promise.allSettled([open(ana), open(beto)]);
  expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
});

test("una caja con turno abierto no se archiva ni cambia de almacén o modo", async () => {
  const { id } = await open(ana);
  const input = { name: "Caja 1", warehouseId, mode: "STORE" as const, active: false };
  await expect(service.saveRegister(a, register, input)).rejects.toThrow("Cierra primero su turno");
  await expect(
    service.saveRegister(a, register, { ...input, mode: "RESTAURANT", active: true }),
  ).rejects.toThrow("Cierra primero su turno");
  await service.saveRegister(a, register, { ...input, name: "Mostrador", active: true });
  await service.closeShift(ana, id, "500", true);
  await service.saveRegister(a, register, input);
  await expect(open(ana)).rejects.toThrow("archivada");
});

test("el retiro lo registra quien supervisa y no pasa de lo que hay", async () => {
  const { id } = await open(ana);
  await move(ana, id, "IN", "100");
  await expect(move(ana, id, "OUT", "50")).rejects.toThrow("Solo quien supervisa");
  await expect(move(a, id, "OUT", "600.01")).rejects.toThrow("no hay tanto efectivo");
  const out = await move(a, id, "OUT", "600");
  const moves = await db.cashMove.findMany({ where: { shiftId: id, amount: { gt: 0 } } });
  await expect(service.cancelCashMove(a, moves[0].id, true)).rejects.toThrow("ya salió");
  await expect(service.cancelCashMove(ana, out.id, true)).rejects.toThrow("Solo quien supervisa");
  await expect(service.cancelCashMove(a, out.id)).rejects.toThrow("el retiro de $600.00");
  await service.cancelCashMove(a, out.id, true);
  await expect(service.cancelCashMove(a, out.id, true)).rejects.toThrow("Ya está anulado");
  expect(await amounts(a, id)).toMatchObject({ Entradas: "$100.00", "Debe haber": "$600.00" });
});

test("el corte cuenta el efectivo, y el cajero lo ve hasta cerrar", async () => {
  const { id } = await open(ana);
  const sale = await newSale();
  await sales.addPayment(ana, sale, payment("300"), false);
  await sales.addPayment(ana, sale, payment("200", "TRANSFER"), false);
  await sales.addPayment(a, sale, payment("50"), false);
  await sales.addPayment(ana, sale, payment("60", "CASH", "2020-01-01"), false);
  await db.sale.update({ where: { id: sale }, data: { balance: -40 } });
  await sales.addPayment(ana, sale, payment("40"), true);

  expect(await queries.getShift(ana, id)).toMatchObject({ summary: null, payments: null });
  expect(await amounts(a, id)).toMatchObject({
    "Cobros en efectivo": "$300.00",
    "Reembolsos en efectivo": "−$40.00",
    "Debe haber": "$760.00",
  });

  await expect(service.closeShift(ana, id, "750")).rejects.toThrow("Contaste $750.00");
  await service.closeShift(ana, id, "750", true);
  await expect(service.closeShift(ana, id, "760", true)).rejects.toThrow("ya está cerrado");
  await expect(move(a, id, "IN", "10")).rejects.toThrow("ya está cerrado");
  expect(await amounts(ana, id)).toMatchObject({
    "Debe haber": "$760.00",
    Contado: "$750.00",
    Diferencia: "Faltan $10.00",
  });

  await expect(open(ana)).rejects.toThrow("Escribe primero el motivo");
  await service.explainDifference(ana, id, "Cambio mal dado");
  await expect(service.explainDifference(ana, id, "Otro")).rejects.toThrow("ya está escrito");
  await open(ana);
  expect((await queries.listShifts(a, list("con-diferencia"))).rows).toMatchObject([
    { difference: "Faltan $10.00", lacksReason: false },
  ]);
});

test("anular un cobro del turno pide supervisar y no cambia un corte hecho", async () => {
  const { id } = await open(ana);
  const sale = await newSale();
  const first = await sales.addPayment(ana, sale, payment("300"), false);
  const second = await sales.addPayment(ana, sale, payment("200"), false);
  await expect(sales.cancelPayment(ana, first.id, true)).rejects.toThrow("pide a quien supervisa");
  await sales.cancelPayment(a, first.id, true);
  expect(await amounts(a, id)).toMatchObject({ "Debe haber": "$700.00" });
  await service.closeShift(a, id, "700", true);
  await expect(sales.cancelPayment(a, second.id)).rejects.toThrow("ya se hizo y no cambia");
  await sales.cancelPayment(a, second.id, true);
  expect(await amounts(ana, id)).toMatchObject({
    "Cobros en efectivo": "$200.00",
    Diferencia: "Cuadra",
  });
  await expect(service.explainDifference(a, id, "x")).rejects.toThrow("no tiene diferencia");
});

test("un cobro simultáneo al cierre queda dentro del corte o fuera del turno", async () => {
  const { id } = await open(ana);
  const sale = await newSale();
  await Promise.all([
    sales.addPayment(ana, sale, payment("300"), false),
    service.closeShift(ana, id, "500", true),
  ]);
  const shift = await db.shift.findUniqueOrThrow({ where: { id }, include: { payments: true } });
  expect(Number(shift.collected)).toBe(shift.payments.length ? 300 : 0);
});

test("cada quien ve sus turnos y quien supervisa, los de sus sucursales", async () => {
  const { id } = await open(ana);
  const beto = await newCashier("Beto");
  expect(await queries.getShift(beto, id)).toBeNull();
  expect((await queries.listShifts(beto, list())).total).toBe(0);
  await expect(service.closeShift(beto, id, "500", true)).rejects.toThrow("Solo quien supervisa");
  expect((await queries.listShifts(ana, list("abiertos"))).total).toBe(1);

  const { companyId } = a;
  const { id: branchId } = await db.branch.create({ data: { companyId, name: "B", code: "B" } });
  const elsewhere = { ...a, branchId, branchIds: [branchId] };
  expect(await queries.getShift(elsewhere, id)).toBeNull();
  expect((await queries.listShifts(elsewhere, list())).total).toBe(0);
  await expect(service.closeShift(elsewhere, id, "500", true)).rejects.toThrow("no trabajas");
  await expect(open(elsewhere)).rejects.toThrow("otra sucursal");

  const other = await newCompany();
  expect(await queries.getShift(other, id)).toBeNull();
  await expect(service.closeShift(other, id, "500", true)).rejects.toThrow("no existe");
  expect(dayOf(new Date("2026-01-01T03:00:00Z"))).toBe("2025-12-31");
});
