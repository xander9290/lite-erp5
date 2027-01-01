import "server-only";
import { audit } from "@/core/audit";
import { assertBranch, assertWarehouse } from "@/core/branch";
import type { Ctx } from "@/core/context";
import { db, type Tx } from "@/core/db";
import { ConfirmError, UserError } from "@/core/errors";
import { Decimal, formatMoney } from "@/core/money";
import { can } from "@/core/permissions";
import { documentFolio } from "@/core/sequence";
import type { CashMoveInput, OpenInput, RegisterInput } from "./schemas";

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
    if (current?.shifts.length && (moved || !input.active))
      throw new UserError(`Cierra primero su turno ${current.shifts[0].folio}.`);
    const register = id
      ? await tx.register.update({ where: { id, companyId }, data: input })
      : await tx.register.create({ data: { ...input, companyId } });
    await audit(tx, ctx, id ? "update" : "create", "register", register.id, input);
    return register;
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
  const collected = sum(payments, false);
  const refunded = sum(payments, true);
  const deposited = sum(moves, false);
  const withdrawn = sum(moves, true);
  const expected = shift.openingCash
    .plus(collected)
    .minus(refunded)
    .plus(deposited)
    .minus(withdrawn);
  const otherPayments = Object.fromEntries([...others].map(([m, sum]) => [m, sum.toFixed(2)]));
  return { collected, refunded, deposited, withdrawn, otherPayments, expected };
}

export function addCashMove(ctx: Ctx, shiftId: string, { type, amount, reason }: CashMoveInput) {
  const out = type === "OUT";
  return db.$transaction(async (tx) => {
    const shift = await lockOpen(tx, ctx, shiftId, { supervisor: out });
    if (out && (await shiftCash(tx, shift)).expected.lessThan(amount))
      throw new UserError("En la caja no hay tanto efectivo.");
    const move = await tx.cashMove.create({
      data: {
        companyId: ctx.companyId,
        shiftId,
        amount: out ? new Decimal(amount).negated() : amount,
        reason,
        createdById: ctx.userId,
      },
    });
    await audit(tx, ctx, "create", "cashMove", move.id, {
      folio: shift.folio,
      amount: move.amount.toFixed(2),
      reason,
    });
    return move;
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
    await audit(tx, ctx, "update", "cashMove", id, { status: "CANCELLED" });
  });
}

/** Corte. La diferencia solo se sabe ya cerrado, para que el conteo sea real. */
export function closeShift(ctx: Ctx, id: string, countedCash: string, confirmed = false) {
  return db.$transaction(async (tx) => {
    const shift = await lockOpen(tx, ctx, id);
    if (!confirmed)
      throw new ConfirmError(
        `Contaste ${formatMoney(countedCash)}. Al cerrar el turno ya no se puede cambiar.`,
      );
    const { expected, ...cash } = await shiftCash(tx, shift);
    const difference = new Decimal(countedCash).minus(expected);
    await tx.shift.update({
      where: { id },
      data: { ...cash, countedCash, difference, closedAt: new Date(), closedById: ctx.userId },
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
