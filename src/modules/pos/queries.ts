import "server-only";
import { listedBranch, openedBranch } from "@/core/branch";
import type { Ctx } from "@/core/context";
import { formatDateTime } from "@/core/dates";
import { db } from "@/core/db";
import { contains, inDays, pageArgs, sortBy, type ListParams } from "@/core/list";
import { formatMoney, type Decimal } from "@/core/money";
import { can } from "@/core/permissions";
import { PAYMENT_METHODS } from "@/core/payment-methods";
import type { PaymentMethod, Prisma } from "@/generated/prisma/client";
import type { RegisterValues } from "./schemas";
import { shiftCash } from "./service";

const differenceLabel = (d: Decimal | null) =>
  !d
    ? ""
    : d.isZero()
      ? "Cuadra"
      : `${d.isNegative() ? "Faltan" : "Sobran"} ${formatMoney(d.abs())}`;
const lacksReason = (s: { difference: Decimal | null; differenceReason: string | null }) =>
  !!s.difference && !s.difference.isZero() && !s.differenceReason;

export async function listRegisters(ctx: Ctx, params: ListParams) {
  const { q, filters } = params;
  const where = {
    companyId: ctx.companyId,
    active: filters.estado !== "archivadas",
    warehouse: listedBranch(ctx, filters.sucursal),
    ...(q && { OR: [{ name: contains(q) }, { warehouse: { name: contains(q) } }] }),
  };
  const [rows, total] = await Promise.all([
    db.register.findMany({
      where,
      include: {
        warehouse: { include: { branch: true } },
        shifts: { where: { closedAt: null }, include: { cashier: true } },
      },
      orderBy: [{ name: "asc" }, { id: "asc" }],
      ...pageArgs(params),
    }),
    db.register.count({ where }),
  ]);
  return {
    rows: rows.map((r) => ({
      id: r.id,
      name: r.name,
      warehouse: r.warehouse.name,
      branch: r.warehouse.branch.name,
      cashier: r.shifts[0]?.cashier.name,
    })),
    total,
  };
}

/** Caja con la forma que espera el formulario, y la sucursal donde se queda. */
export async function getRegister(ctx: Ctx, id: string) {
  const r = await db.register.findFirst({
    where: { id, companyId: ctx.companyId, warehouse: openedBranch(ctx) },
    include: { warehouse: true },
  });
  const values: RegisterValues | null = r && {
    name: r.name,
    warehouseId: r.warehouseId,
    active: r.active,
  };
  return r && values && { values, branchId: r.warehouse.branchId };
}

/** Cajas de la sucursal activa donde se puede abrir un turno. */
export const freeRegisters = async ({ companyId, branchId }: Ctx) =>
  (
    await db.register.findMany({
      where: {
        companyId,
        active: true,
        warehouse: { branchId, active: true },
        shifts: { none: { closedAt: null } },
      },
      orderBy: { name: "asc" },
    })
  ).map((r) => ({ value: r.id, label: r.name }));

/** Turno abierto de quien pregunta. */
export const myShift = ({ companyId, userId }: Ctx) =>
  db.shift.findFirst({
    where: { companyId, cashierId: userId, closedAt: null },
    select: {
      id: true,
      folio: true,
      warehouseId: true,
      register: { select: { name: true } },
    },
  });

/** Turnos abiertos de una sucursal, de donde puede salir un reembolso. */
export const openShifts = async ({ companyId }: Ctx, branchId: string) =>
  (
    await db.shift.findMany({
      where: { companyId, closedAt: null, warehouse: { branchId } },
      include: { register: true, cashier: true },
      orderBy: { openedAt: "asc" },
    })
  ).map((s) => ({ value: s.id, label: `${s.register.name} · ${s.cashier.name}` }));

/** Quien supervisa ve los de la sucursal; los demás, solo los suyos. */
export async function listShifts(ctx: Ctx, params: ListParams) {
  const { q, filters } = params;
  const where: Prisma.ShiftWhereInput = {
    companyId: ctx.companyId,
    openedAt: inDays(params),
    ...(can(ctx.permissions, "pos.supervise")
      ? { warehouse: listedBranch(ctx, filters.sucursal) }
      : { cashierId: ctx.userId }),
    ...(filters.estado === "abiertos" && { closedAt: null }),
    ...(filters.estado === "con-diferencia" && { difference: { not: 0 } }),
    ...(q && {
      OR: [
        { folio: contains(q) },
        { register: { name: contains(q) } },
        { cashier: { name: contains(q) } },
      ],
    }),
  };
  const [rows, total] = await Promise.all([
    db.shift.findMany({
      where,
      include: { register: true, cashier: true },
      orderBy: sortBy<Prisma.ShiftOrderByWithRelationInput>(
        params,
        {
          folio: (folio) => ({ folio }),
          abierto: (openedAt) => ({ openedAt }),
          diferencia: (sort) => ({ difference: { sort, nulls: "last" } }),
        },
        [{ openedAt: "desc" }, { id: "asc" }],
      ),
      ...pageArgs(params),
    }),
    db.shift.count({ where }),
  ]);
  return {
    rows: rows.map((s) => ({
      id: s.id,
      folio: s.folio,
      register: s.register.name,
      cashier: s.cashier.name,
      openedAt: formatDateTime(s.openedAt),
      closedAt: s.closedAt && formatDateTime(s.closedAt),
      counted: s.countedCash && formatMoney(s.countedCash),
      difference: differenceLabel(s.difference),
      short: !!s.difference && !s.difference.isZero(),
      lacksReason: lacksReason(s),
    })),
    total,
  };
}

export async function getShift(ctx: Ctx, id: string) {
  const supervises = can(ctx.permissions, "pos.supervise");
  const s = await db.shift.findFirst({
    where: {
      id,
      companyId: ctx.companyId,
      OR: [{ cashierId: ctx.userId }, ...(supervises ? [{ warehouse: openedBranch(ctx) }] : [])],
    },
    include: {
      register: true,
      cashier: true,
      closedBy: true,
      warehouse: { include: { branch: true } },
      moves: { include: { createdBy: true }, orderBy: { createdAt: "asc" } },
      sales: {
        where: { NOT: { confirmedAt: null } },
        orderBy: { confirmedAt: "desc" },
      },
      payments: {
        include: { lines: { include: { sale: { select: { folio: true } } } } },
        orderBy: { createdAt: "asc" },
      },
    },
  });
  if (!s) return null;
  const mine = s.cashierId === ctx.userId;
  const inBranch = ctx.branchIds.includes(s.warehouse.branchId);
  // Nadie ve lo esperado de su propio turno hasta que lo cierra.
  const blind = !s.closedAt && mine;
  const { collected, refunded, deposited, withdrawn, otherPayments } = s.closedAt
    ? {
        collected: s.collected!,
        refunded: s.refunded!,
        deposited: s.deposited!,
        withdrawn: s.withdrawn!,
        otherPayments: (s.otherPayments ?? {}) as Record<string, string>,
      }
    : await shiftCash(db, s);
  const expected = s.openingCash.plus(collected).minus(refunded).plus(deposited).minus(withdrawn);
  return {
    folio: s.folio,
    branch: s.warehouse.branch.name,
    register: s.register.name,
    cashier: s.cashier.name,
    openedAt: formatDateTime(s.openedAt),
    closedAt: s.closedAt && formatDateTime(s.closedAt),
    closedBy: s.closedBy?.name,
    openingCash: formatMoney(s.openingCash),
    mine,
    /** Puede cerrarlo, registrar entradas y escribir el motivo. */
    canWork: mine || (supervises && inBranch),
    canSupervise: supervises && inBranch,
    lacksReason: lacksReason(s),
    differenceReason: s.differenceReason,
    summary: blind
      ? null
      : [
          { name: "Fondo inicial", amount: formatMoney(s.openingCash) },
          { name: "Cobros en efectivo", amount: formatMoney(collected) },
          { name: "Reembolsos en efectivo", amount: formatMoney(refunded.negated()) },
          { name: "Entradas", amount: formatMoney(deposited) },
          { name: "Retiros", amount: formatMoney(withdrawn.negated()) },
          { name: "Debe haber", amount: formatMoney(expected) },
          ...(s.countedCash
            ? [
                { name: "Contado", amount: formatMoney(s.countedCash) },
                { name: "Diferencia", amount: differenceLabel(s.difference) },
              ]
            : []),
        ],
    /** Lo cobrado sin efectivo, por forma de pago. */
    others: blind
      ? []
      : Object.entries(otherPayments).map(([method, amount]) => ({
          name: PAYMENT_METHODS[method as PaymentMethod],
          amount: formatMoney(amount),
        })),
    sales: s.sales.map((v) => ({
      id: v.id,
      folio: v.folio,
      at: formatDateTime(v.confirmedAt!),
      customer: v.customerName,
      total: blind ? null : formatMoney(v.total),
      cancelled: v.status === "CANCELLED",
    })),
    moves: s.moves.map((m) => ({
      id: m.id,
      type: m.amount.isNegative() ? "Retiro" : "Entrada",
      amount: formatMoney(m.amount.abs()),
      reason: m.reason,
      by: m.createdBy.name,
      at: formatDateTime(m.createdAt),
      cancelled: !!m.cancelledAt,
    })),
    payments: blind
      ? null
      : s.payments.map((p) => ({
          id: p.id,
          folio: p.folio,
          at: formatDateTime(p.createdAt),
          customer: p.customerName,
          method: PAYMENT_METHODS[p.method],
          sales: p.lines.map((l) => l.sale.folio).join(", "),
          amount: formatMoney(p.amount),
          cancelled: !!p.cancelledAt,
        })),
  };
}
