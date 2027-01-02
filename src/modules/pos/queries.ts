import "server-only";
import { listedBranch, openedBranch } from "@/core/branch";
import type { Ctx } from "@/core/context";
import { formatDateTime } from "@/core/dates";
import { db } from "@/core/db";
import { contains, inDays, matching, pageArgs, sortBy, type ListParams } from "@/core/list";
import { Decimal, formatMoney } from "@/core/money";
import { REGISTER_MODES } from "@/core/menu";
import { can } from "@/core/permissions";
import { PAYMENT_METHODS } from "@/core/payment-methods";
import type { PaymentMethod, Prisma } from "@/generated/prisma/client";
import type { RegisterValues, TableValues } from "./schemas";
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
  const { filters } = params;
  const where = {
    companyId: ctx.companyId,
    active: filters.estado !== "archivadas",
    warehouse: listedBranch(ctx, filters.sucursal),
    ...matching(params, (q) => [{ name: contains(q) }, { warehouse: { name: contains(q) } }]),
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
      mode: REGISTER_MODES[r.mode],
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
    mode: r.mode,
    printerId: r.printerId ?? "",
    hasDrawer: r.hasDrawer,
    scaleId: r.scaleId ?? "",
    active: r.active,
  };
  return r && values && { values, branchId: r.warehouse.branchId };
}

export async function listTables(ctx: Ctx, params: ListParams) {
  const { filters } = params;
  const where = {
    companyId: ctx.companyId,
    branchId: ctx.branchId,
    active: filters.estado !== "archivadas",
    ...matching(params, (q) => [{ name: contains(q) }, { zone: contains(q) }]),
  };
  const [rows, total] = await Promise.all([
    db.diningTable.findMany({
      where,
      orderBy: [{ zone: "asc" }, { position: "asc" }, { name: "asc" }],
      ...pageArgs(params),
    }),
    db.diningTable.count({ where }),
  ]);
  return { rows, total };
}

export async function getTableValues(ctx: Ctx, id: string): Promise<TableValues | null> {
  const t = await db.diningTable.findFirst({
    where: { id, companyId: ctx.companyId, branchId: { in: ctx.branchIds } },
  });
  return t && { name: t.name, zone: t.zone, position: String(t.position), active: t.active };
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
      warehouse: { select: { branchId: true } },
      _count: { select: { sales: true } },
      register: {
        select: { name: true, mode: true, printerId: true, hasDrawer: true, scaleId: true },
      },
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

const RECENT = 100;

/** Últimos turnos de la sucursal activa, abiertos o cerrados, para elegir uno. */
export const recentShifts = async ({ companyId, branchId }: Ctx) =>
  (
    await db.shift.findMany({
      where: { companyId, warehouse: { branchId } },
      include: { register: true, cashier: true },
      orderBy: { openedAt: "desc" },
      take: RECENT,
    })
  ).map((s) => ({
    value: s.id,
    label: `${s.folio} · ${s.register.name} · ${s.cashier.name} · ${formatDateTime(s.openedAt)}`,
  }));

/** Quien supervisa ve los de la sucursal; los demás, solo los suyos. */
export async function listShifts(ctx: Ctx, params: ListParams) {
  const { filters } = params;
  const where: Prisma.ShiftWhereInput = {
    companyId: ctx.companyId,
    openedAt: inDays(params),
    ...(can(ctx.permissions, "pos.supervise")
      ? { warehouse: listedBranch(ctx, filters.sucursal) }
      : { cashierId: ctx.userId }),
    ...(filters.estado === "abiertos" && { closedAt: null }),
    ...(filters.estado === "con-diferencia" && { difference: { not: 0 } }),
    ...matching(params, (q) => [
      { folio: contains(q) },
      { register: { name: contains(q) } },
      { cashier: { name: contains(q) } },
    ]),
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
      tips: {
        include: { sale: { include: { attendedBy: { include: { user: true } } } } },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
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
  // Con el turno cerrado ya no cambian.
  const tips = s.tips.filter((t) => !t.cancelledAt);
  const tipsOf = (rows: typeof tips) => rows.reduce((sum, t) => sum.plus(t.amount), new Decimal(0));
  const cashTips = tipsOf(tips.filter((t) => t.method === "CASH"));
  const expected = s.openingCash
    .plus(collected)
    .minus(refunded)
    .plus(cashTips)
    .plus(deposited)
    .minus(withdrawn);
  const otherTips = Map.groupBy(
    tips.filter((t) => t.method !== "CASH"),
    (t) => t.method,
  );
  return {
    folio: s.folio,
    branch: s.warehouse.branch.name,
    branchId: s.warehouse.branchId,
    register: s.register.name,
    hasDrawer: s.register.hasDrawer && !!s.register.printerId,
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
          ...(tips.length ? [{ name: "Propinas en efectivo", amount: formatMoney(cashTips) }] : []),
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
      : [
          ...Object.entries(otherPayments).map(([method, amount]) => ({
            name: PAYMENT_METHODS[method as PaymentMethod],
            amount: formatMoney(amount),
          })),
          ...[...otherTips].map(([method, rows]) => ({
            name: `Propinas en ${PAYMENT_METHODS[method].toLowerCase()}`,
            amount: formatMoney(tipsOf(rows)),
          })),
        ],
    tips: s.tips.map((t) => ({
      id: t.id,
      at: formatDateTime(t.createdAt),
      saleId: t.saleId,
      folio: t.sale.folio,
      waiter: t.sale.attendedBy.user.name,
      method: PAYMENT_METHODS[t.method],
      amount: formatMoney(t.amount),
      cancelled: !!t.cancelledAt,
      paid: !!t.moveId,
    })),
    /** Propinas por mesero. */
    waiters: [...Map.groupBy(tips, (t) => t.sale.attendedById)].map(([id, rows]) => {
      const left = tipsOf(rows.filter((t) => !t.moveId));
      const total = tipsOf(rows);
      return {
        id,
        name: rows[0].sale.attendedBy.user.name,
        total: formatMoney(total),
        paid: formatMoney(total.minus(left)),
        left: formatMoney(left),
        isPaid: left.isZero(),
      };
    }),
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
