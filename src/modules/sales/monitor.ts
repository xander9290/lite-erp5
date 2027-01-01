import "server-only";
import type { z } from "zod";
import type { Ctx } from "@/core/context";
import { formatDateTime, showDate } from "@/core/dates";
import { db } from "@/core/db";
import { inDays } from "@/core/list";
import { Decimal, formatMoney } from "@/core/money";
import { paymentMethods, PAYMENT_METHODS } from "@/core/payment-methods";
import { confirmKey } from "@/modules/pos";
import type { monitorSchema } from "./schemas";

const SERVICES = { TABLE: "Comedor", TAKEOUT: "Para llevar", DELIVERY: "A domicilio" };
const COUNTER = "Mostrador";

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
  const sales = await db.sale.findMany({
    where: {
      companyId,
      status: "CONFIRMED",
      warehouse: { branchId },
      ...(shiftId
        ? { shiftId }
        : {
            shiftId: { not: null },
            confirmedAt: inDays({ q: "", page: 1, filters: {}, from: day, to: day }),
          }),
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
    services: group(
      rows.map((s) => ({ name: s.bill ? SERVICES[s.bill.type] : COUNTER, amount: s.amount })),
    ),
    couriers: group(
      rows.flatMap((s) => (s.bill?.driver ? [{ name: s.bill.driver.name, amount: s.amount }] : [])),
    ),
  };
}

export type SalesReport = Awaited<ReturnType<typeof salesMonitor>>;
