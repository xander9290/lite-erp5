import "server-only";
import { audit } from "@/core/audit";
import { assertBranch, assertWarehouse } from "@/core/branch";
import type { Ctx } from "@/core/context";
import { formatDateTime } from "@/core/dates";
import { db, type Tx } from "@/core/db";
import { ConfirmError, UserError } from "@/core/errors";
import { Decimal, formatMoney } from "@/core/money";
import { can } from "@/core/permissions";
import { documentFolio, restartOrders } from "@/core/sequence";
import { openDrawer } from "@/modules/devices";
import type { CashMoveInput, OpenInput, RegisterInput, TableInput } from "./schemas";
import { authorize } from "./supervisor";

/** Un turno no se abre en la caja mientras dure la transacción. */
async function lockRegister(tx: Tx, companyId: string, id: string) {
  await tx.$queryRaw`SELECT 1 FROM "Register" WHERE "id" = ${id} AND "companyId" = ${companyId} FOR NO KEY UPDATE`;
  const register = await tx.register.findFirst({
    where: { id, companyId },
    include: { shifts: { where: { closedAt: null }, include: { cashier: true } } },
  });
  if (!register) throw new UserError("La caja no existe.");
  return register;
}

export function saveRegister(ctx: Ctx, id: string | null, input: RegisterInput) {
  const { companyId } = ctx;
  return db.$transaction(async (tx) => {
    const current = id ? await lockRegister(tx, companyId, id) : null;
    if (current) await assertBranch(tx, ctx, current.warehouseId);
    const moved = input.warehouseId !== current?.warehouseId;
    if (moved) await assertWarehouse(tx, ctx, input.warehouseId, current?.warehouseId);
    const changed = moved || input.mode !== current?.mode;
    if (current?.shifts.length && (changed || !input.active))
      throw new UserError(`Cierra primero su turno ${current.shifts[0].folio}.`);
    for (const [type, deviceId] of [
      ["PRINTER", input.printerId],
      ["SCALE", input.scaleId],
    ] as const) {
      const bridge = { branch: { warehouses: { some: { id: input.warehouseId } } } };
      if (
        deviceId &&
        !(await tx.device.count({ where: { id: deviceId, companyId, type, bridge } }))
      )
        throw new UserError("El equipo no existe o es de otra sucursal.");
    }
    const register = id
      ? await tx.register.update({ where: { id, companyId }, data: input })
      : await tx.register.create({ data: { ...input, companyId } });
    if (input.mode === "RESTAURANT" && !(await tx.prepArea.count({ where: { companyId } })))
      await tx.prepArea.createMany({
        data: ["Cocina", "Barra"].map((name, i) => ({ companyId, name, position: i + 1 })),
      });
    await audit(tx, ctx, id ? "update" : "create", "register", register.id, input);
    return register;
  });
}

/** Mesa de la sucursal activa; ya creada, se queda en la suya. */
export function saveTable(ctx: Ctx, id: string | null, input: TableInput) {
  const { companyId, branchId } = ctx;
  return db.$transaction(async (tx) => {
    if (id) {
      await tx.$queryRaw`SELECT 1 FROM "DiningTable" WHERE "id" = ${id} FOR UPDATE`;
      const current = await tx.diningTable.findFirst({
        where: { id, companyId, branchId: { in: ctx.branchIds } },
        include: { bills: { where: { sale: { status: "DRAFT" } } } },
      });
      if (!current) throw new UserError("La mesa no existe.");
      if (!input.active && current.bills.length)
        throw new UserError("Tiene una cuenta abierta. Cóbrala o cámbiala de mesa primero.");
    }
    const table = id
      ? await tx.diningTable.update({ where: { id, companyId }, data: input })
      : await tx.diningTable.create({ data: { ...input, companyId, branchId } });
    await audit(tx, ctx, id ? "update" : "create", "diningTable", table.id, input);
    return table;
  });
}

export function openShift(ctx: Ctx, { registerId, openingCash }: OpenInput) {
  const { companyId, userId } = ctx;
  return db.$transaction(async (tx) => {
    const register = await lockRegister(tx, companyId, registerId);
    if (!register.active) throw new UserError("La caja está archivada.");
    await assertWarehouse(tx, ctx, register.warehouseId);
    if (register.shifts.length)
      throw new UserError(
        `${register.name} ya tiene un turno abierto, de ${register.shifts[0].cashier.name}.`,
      );
    // Que no abra dos a la vez en cajas distintas.
    await tx.$queryRaw`SELECT 1 FROM "Membership" WHERE "userId" = ${userId} AND "companyId" = ${companyId} FOR NO KEY UPDATE`;
    const mine = await tx.shift.findFirst({
      where: {
        companyId,
        cashierId: userId,
        OR: [{ closedAt: null }, { NOT: { difference: 0 }, differenceReason: null }],
      },
    });
    if (mine)
      throw new UserError(
        mine.closedAt
          ? `Escribe primero el motivo de la diferencia en ${mine.folio}.`
          : `Ya tienes abierto el turno ${mine.folio}.`,
      );
    const { warehouseId } = register;
    const shift = await tx.shift.create({
      data: {
        companyId,
        registerId,
        warehouseId,
        cashierId: userId,
        openingCash,
        folio: await documentFolio(tx, companyId, "shift", "TUR/", warehouseId),
      },
    });
    if (register.mode === "RESTAURANT") {
      // Las cajas de la sucursal comparten la numeración: se reinicia con el primer turno.
      const { branchId } = await tx.warehouse.findUniqueOrThrow({ where: { id: warehouseId } });
      const others = await tx.shift.count({
        where: {
          ...{ companyId, closedAt: null, id: { not: shift.id } },
          ...{ register: { mode: "RESTAURANT" }, warehouse: { branchId } },
        },
      });
      if (!others) await restartOrders(tx, companyId, branchId);
    }
    await audit(tx, ctx, "create", "shift", shift.id, {
      folio: shift.folio,
      registerId,
      openingCash,
    });
    return shift;
  });
}

/** Turno bloqueado. Lo mueve su cajero o quien supervisa en su sucursal. */
async function lockShift(tx: Tx, ctx: Ctx, id: string, { supervisor = false } = {}) {
  await tx.$queryRaw`SELECT 1 FROM "Shift" WHERE "id" = ${id} AND "companyId" = ${ctx.companyId} FOR UPDATE`;
  const shift = await tx.shift.findFirst({ where: { id, companyId: ctx.companyId } });
  if (!shift) throw new UserError("El turno no existe.");
  if (supervisor || shift.cashierId !== ctx.userId) {
    if (!can(ctx.permissions, "pos.supervise"))
      throw new UserError("Solo quien supervisa cajas puede hacerlo.");
    await assertBranch(tx, ctx, shift.warehouseId);
  }
  return shift;
}

export async function lockOpen(...args: Parameters<typeof lockShift>) {
  const shift = await lockShift(...args);
  if (shift.closedAt) throw new UserError("El turno ya está cerrado.");
  return shift;
}

/** Lo que entró y salió de un turno abierto, y el efectivo que debe haber. */
export async function shiftCash(tx: Tx, shift: { id: string; openingCash: Decimal }) {
  const live = { shiftId: shift.id, cancelledAt: null };
  const sum = (rows: { amount: Decimal }[], out: boolean) =>
    rows
      .filter((r) => r.amount.isNegative() === out)
      .reduce((total, r) => total.plus(r.amount.abs()), new Decimal(0));
  const all = await tx.payment.findMany({ where: live, orderBy: { createdAt: "asc" } });
  const payments = all.filter((p) => p.method === "CASH");
  const moves = await tx.cashMove.findMany({ where: live });
  const others = new Map<string, Decimal>();
  for (const { method, amount } of all)
    if (method !== "CASH") others.set(method, amount.plus(others.get(method) ?? 0));
  const tips = sum(await tx.tip.findMany({ where: { ...live, method: "CASH" } }), false);
  const collected = sum(payments, false);
  const refunded = sum(payments, true);
  const deposited = sum(moves, false);
  const withdrawn = sum(moves, true);
  const expected = shift.openingCash
    .plus(collected)
    .minus(refunded)
    .plus(tips)
    .plus(deposited)
    .minus(withdrawn);
  const otherPayments = Object.fromEntries([...others].map(([m, sum]) => [m, sum.toFixed(2)]));
  return { collected, refunded, deposited, withdrawn, otherPayments, tips, expected };
}

/** Efectivo que entra o, si es negativo, sale del turno. No sale más de lo que hay. */
async function moveCash(
  tx: Tx,
  ctx: Ctx,
  shift: Awaited<ReturnType<typeof lockOpen>>,
  amount: Decimal,
  reason: string,
) {
  const out = amount.isNegative();
  if (out && (await shiftCash(tx, shift)).expected.lessThan(amount.abs()))
    throw new UserError("En la caja no hay tanto efectivo.");
  const move = await tx.cashMove.create({
    data: {
      companyId: ctx.companyId,
      shiftId: shift.id,
      amount,
      reason,
      createdById: ctx.userId,
    },
  });
  await audit(tx, ctx, "create", "cashMove", move.id, {
    folio: shift.folio,
    amount: amount.toFixed(2),
    reason,
  });
  await openDrawer(tx, ctx.companyId, shift.registerId, out ? "Retiro" : "Entrada");
  return move;
}

export function addCashMove(ctx: Ctx, shiftId: string, { type, amount, reason }: CashMoveInput) {
  const out = type === "OUT";
  return db.$transaction(async (tx) => {
    const shift = await lockOpen(tx, ctx, shiftId, { supervisor: out });
    return moveCash(tx, ctx, shift, new Decimal(amount).times(out ? -1 : 1), reason);
  });
}

const liveTips = { cancelledAt: null, moveId: null };

/** Entrega en efectivo las propinas del turno a su mesero: todas, también las de tarjeta. */
export function payTips(ctx: Ctx, shiftId: string, waiterId: string, confirmed = false) {
  return db.$transaction(async (tx) => {
    const shift = await lockOpen(tx, ctx, shiftId, { supervisor: true });
    const tips = await tx.tip.findMany({
      where: { ...liveTips, shiftId, sale: { attendedById: waiterId } },
      include: { sale: { include: { attendedBy: { include: { user: true } } } } },
    });
    if (!tips.length) throw new UserError("Ya no tiene propinas por entregar.");
    const total = tips.reduce((sum, t) => sum.plus(t.amount), new Decimal(0));
    const { name } = tips[0].sale.attendedBy.user;
    const move = await moveCash(tx, ctx, shift, total.negated(), `Propinas de ${name}`);
    if (!confirmed) throw new ConfirmError(`Entrega ${formatMoney(total)} en efectivo a ${name}.`);
    await tx.tip.updateMany({
      where: { id: { in: tips.map((t) => t.id) } },
      data: { moveId: move.id },
    });
  });
}

export function cancelTip(ctx: Ctx, id: string, confirmed = false) {
  return db.$transaction(async (tx) => {
    const found = await tx.tip.findFirst({ where: { id, companyId: ctx.companyId } });
    if (!found) throw new UserError("La propina no existe.");
    const shift = await lockOpen(tx, ctx, found.shiftId, { supervisor: true });
    const tip = await tx.tip.findUniqueOrThrow({ where: { id } });
    if (tip.cancelledAt) throw new UserError("Ya está anulada.");
    if (tip.moveId) throw new UserError("Ya se entregó. Anula primero su retiro.");
    if (tip.method === "CASH" && (await shiftCash(tx, shift)).expected.lessThan(tip.amount))
      throw new UserError("Ese efectivo ya salió de la caja.");
    const amount = formatMoney(tip.amount);
    if (!confirmed) throw new ConfirmError(`Se anulará la propina de ${amount}.`);
    await tx.tip.update({ where: { id }, data: { cancelledAt: new Date() } });
    await audit(tx, ctx, "update", "sale", tip.saleId, { tipCancelled: amount });
  });
}

/** Abre el cajón sin una venta. Queda en el historial del turno, con su motivo y quién autorizó. */
export async function openShiftDrawer(
  ctx: Ctx,
  id: string,
  reason: string,
  by?: { supervisorId: string; key: string },
) {
  const mine =
    by &&
    (await db.shift.findFirst({
      where: { id, companyId: ctx.companyId, cashierId: ctx.userId, closedAt: null },
      include: { warehouse: true },
    }));
  if (by && !mine) throw new UserError("Solo se abre el cajón de tu turno.");
  const authorizedBy =
    by && mine && (await authorize(ctx, mine.warehouse.branchId, by.supervisorId, by.key));
  return db.$transaction(async (tx) => {
    const shift = await lockOpen(tx, ctx, id, { supervisor: !authorizedBy });
    if (!(await openDrawer(tx, ctx.companyId, shift.registerId, "Cajón")))
      throw new UserError("La caja no tiene un cajón conectado a su impresora.");
    await audit(tx, ctx, "update", "shift", id, {
      // Con la hora, dos iguales no se confunden con una.
      drawerOpened: [reason, formatDateTime(new Date()), authorizedBy && `autorizó ${authorizedBy}`]
        .filter(Boolean)
        .join(" · "),
    });
    return { id };
  });
}

export function cancelCashMove(ctx: Ctx, id: string, confirmed = false) {
  const { companyId } = ctx;
  return db.$transaction(async (tx) => {
    const found = await tx.cashMove.findFirst({ where: { id, companyId } });
    if (!found) throw new UserError("El movimiento no existe.");
    const shift = await lockOpen(tx, ctx, found.shiftId, { supervisor: true });
    const { amount, cancelledAt } = await tx.cashMove.findUniqueOrThrow({ where: { id } });
    if (cancelledAt) throw new UserError("Ya está anulado.");
    if (amount.isPositive() && (await shiftCash(tx, shift)).expected.lessThan(amount))
      throw new UserError("Ese efectivo ya salió de la caja.");
    if (!confirmed)
      throw new ConfirmError(
        `Se anulará ${amount.isNegative() ? "el retiro" : "la entrada"} de ${formatMoney(amount.abs())}.`,
      );
    await tx.cashMove.update({ where: { id }, data: { cancelledAt: new Date() } });
    await tx.tip.updateMany({ where: { moveId: id }, data: { moveId: null } });
    await audit(tx, ctx, "update", "cashMove", id, { status: "CANCELLED" });
  });
}

/** Corte. La diferencia solo se sabe ya cerrado, para que el conteo sea real. */
export function closeShift(ctx: Ctx, id: string, countedCash: string, confirmed = false) {
  return db.$transaction(async (tx) => {
    const shift = await lockOpen(tx, ctx, id);
    if (!confirmed) {
      const { branchId } = await tx.warehouse.findUniqueOrThrow({
        where: { id: shift.warehouseId },
      });
      const bills = await tx.bill.count({
        where: { companyId: ctx.companyId, sale: { status: "DRAFT", warehouse: { branchId } } },
      });
      const unpaid = await tx.tip.count({ where: { ...liveTips, shiftId: id } });
      const pending =
        bills === 0
          ? ""
          : bills === 1
            ? " Queda 1 cuenta abierta, que cobrará el siguiente turno."
            : ` Quedan ${bills} cuentas abiertas, que cobrará el siguiente turno.`;
      throw new ConfirmError(
        `Contaste ${formatMoney(countedCash)}. Al cerrar el turno ya no se puede cambiar.${pending}${unpaid ? " Hay propinas sin entregar." : ""}`,
      );
    }
    const cash = await shiftCash(tx, shift);
    const { collected, refunded, deposited, withdrawn, otherPayments, expected } = cash;
    const difference = new Decimal(countedCash).minus(expected);
    await tx.shift.update({
      where: { id },
      data: {
        ...{ collected, refunded, deposited, withdrawn, otherPayments },
        ...{ countedCash, difference, closedAt: new Date(), closedById: ctx.userId },
      },
    });
    await audit(tx, ctx, "update", "shift", id, {
      closed: true,
      countedCash,
      difference: difference.toFixed(2),
    });
    return shift;
  });
}

export function explainDifference(ctx: Ctx, id: string, differenceReason: string) {
  return db.$transaction(async (tx) => {
    const { difference, differenceReason: written } = await lockShift(tx, ctx, id);
    if (!difference || difference.isZero()) throw new UserError("El corte no tiene diferencia.");
    if (written) throw new UserError("El motivo ya está escrito.");
    await tx.shift.update({ where: { id }, data: { differenceReason } });
    await audit(tx, ctx, "update", "shift", id, { differenceReason });
  });
}
