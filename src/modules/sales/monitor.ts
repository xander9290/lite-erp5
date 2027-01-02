import "server-only";
import type { z } from "zod";
import type { Ctx } from "@/core/context";
import { formatDateTime, showDate, today } from "@/core/dates";
import { db } from "@/core/db";
import { inDays } from "@/core/list";
import { Decimal, formatMoney } from "@/core/money";
import { paymentMethods, PAYMENT_METHODS } from "@/core/payment-methods";
import { confirmKey } from "@/modules/pos";
import type { monitorSchema } from "./schemas";

const SERVICES = { TABLE: "Comedor", TAKEOUT: "Para llevar", DELIVERY: "A domicilio" };
const COUNTER = "Mostrador";

const serviceOf = (sale: { bill: { type: keyof typeof SERVICES } | null }) =>
  sale.bill ? SERVICES[sale.bill.type] : COUNTER;

const sum = (amounts: Decimal[]) => amounts.reduce((all, a) => all.plus(a), new Decimal(0));

/** Agrupa por nombre: cuántos hay y cuánto suman, primero lo que más. */
const group = (rows: { name: string; amount: Decimal }[]) =>
  [...Map.groupBy(rows, (r) => r.name)]
    .map(([name, own]) => ({ name, count: own.length, total: sum(own.map((r) => r.amount)) }))
    .sort((a, b) => b.total.comparedTo(a.total))
    .map((r) => ({ ...r, total: formatMoney(r.total) }));

/**
 * Ventas de caja de la sucursal activa, de un día o un turno, sin las canceladas ni lo devuelto.
 * Pide la clave de quien consulta: revela lo que el corte a ciegas esconde.
 */
export async function salesMonitor(
  ctx: Ctx,
  { day, shiftId, key }: z.output<typeof monitorSchema>,
) {
  await confirmKey(ctx, key);
  const { companyId, branchId } = ctx;
  const shift =
    shiftId &&
    (await db.shift.findFirst({
      where: { id: shiftId, companyId, warehouse: { branchId } },
      include: { register: true },
    }));
  const inDay = inDays({ q: "", page: 1, filters: {}, from: day, to: day });
  // Lo que falta cobrar es de este momento: no se pregunta por otro día ni por un turno cerrado.
  const isNow = shiftId ? !!shift && !shift.closedAt : day === today();
  const [open, withdrawals] = await Promise.all([
    isNow
      ? db.sale.findMany({
          where: {
            ...{ companyId, status: "DRAFT", warehouse: { branchId } },
            OR: [{ bill: { isNot: null } }, { shiftId: { not: null } }],
          },
          include: { bill: true },
        })
      : [],
    db.cashMove.findMany({
      where: {
        ...{ companyId, cancelledAt: null, amount: { lt: 0 } },
        shift: { warehouse: { branchId } },
        ...(shiftId ? { shiftId } : { createdAt: inDay }),
      },
      include: { createdBy: true, shift: { include: { register: true } } },
      orderBy: { createdAt: "asc" },
    }),
  ]);
  const sales = await db.sale.findMany({
    where: {
      companyId,
      status: "CONFIRMED",
      warehouse: { branchId },
      ...(shiftId ? { shiftId } : { shiftId: { not: null }, confirmedAt: inDay }),
    },
    include: {
      bill: { include: { driver: true } },
      returns: { where: { cancelledAt: null } },
      tips: { where: { cancelledAt: null } },
      payments: { where: { payment: { cancelledAt: null } }, include: { payment: true } },
    },
  });
  const rows = sales.map((s) => ({
    ...s,
    returned: sum(s.returns.map((r) => r.total)),
    amount: s.total.minus(sum(s.returns.map((r) => r.total))),
  }));
  const payments = rows.flatMap((s) => s.payments);
  const unpaid = sum(rows.map((s) => s.balance));
  return {
    title: shift ? `${shift.folio} · ${shift.register.name}` : showDate(day),
    at: formatDateTime(new Date()),
    count: sales.length,
    total: formatMoney(sum(rows.map((s) => s.amount))),
    returned: formatMoney(sum(rows.map((s) => s.returned))),
    tips: formatMoney(sum(rows.flatMap((s) => s.tips.map((t) => t.amount)))),
    /** Ya con lo reembolsado. Junto con lo que falta cobrar da el total. */
    methods: [
      ...[...paymentMethods, "CARD" as const].flatMap((method) => {
        const own = payments.filter((p) => p.payment.method === method);
        return own.length
          ? [{ name: PAYMENT_METHODS[method], amount: formatMoney(sum(own.map((p) => p.amount))) }]
          : [];
      }),
      ...(unpaid.isZero() ? [] : [{ name: "Por cobrar", amount: formatMoney(unpaid) }]),
    ],
    services: group(rows.map((s) => ({ name: serviceOf(s), amount: s.amount }))),
    /** Cuentas abiertas y ventas pendientes de la sucursal, aún fuera del total. */
    open: isNow && {
      total: formatMoney(sum(open.map((s) => s.total))),
      services: group(open.map((s) => ({ name: serviceOf(s), amount: s.total }))),
    },
    /** Efectivo que salió de las cajas sin ser de una venta, también las propinas entregadas. */
    withdrawals: {
      total: formatMoney(sum(withdrawals.map((m) => m.amount.negated()))),
      rows: withdrawals.map((m) => ({
        at: formatDateTime(m.createdAt),
        register: m.shift.register.name,
        reason: m.reason,
        by: m.createdBy.name,
        amount: formatMoney(m.amount.negated()),
      })),
    },
    couriers: group(
      rows.flatMap((s) => (s.bill?.driver ? [{ name: s.bill.driver.name, amount: s.amount }] : [])),
    ),
  };
}

export type SalesReport = Awaited<ReturnType<typeof salesMonitor>>;
