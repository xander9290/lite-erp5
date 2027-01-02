import "server-only";
import type { Ctx } from "@/core/context";
import { dateLabel, dateText, formatDateTime, today } from "@/core/dates";
import { db } from "@/core/db";
import {
  contains,
  inDates,
  likePattern,
  matching,
  pageArgs,
  searches,
  sortBy,
  type ListParams,
} from "@/core/list";
import { Decimal, decimalText, formatMoney } from "@/core/money";
import { PAYMENT_METHODS } from "@/core/payment-methods";
import { Prisma } from "@/generated/prisma/client";
import { receivedAmounts, returnedAmount } from "./amounts";
import type { InvoiceValues } from "./schemas";
import { receivedLines } from "./service";

const zero = new Decimal(0);

/** `pending` deja solo lo que se debe o está a favor, primero lo que vence antes. */
export async function listInvoices({ companyId }: Ctx, params: ListParams, pending = false) {
  const { filters } = params;
  const confirmed = { status: "CONFIRMED" as const };
  const status = {
    borrador: { status: "DRAFT" as const },
    confirmada: confirmed,
    cancelada: { status: "CANCELLED" as const },
    vencida: { ...confirmed, balance: { gt: 0 }, dueDate: { lt: new Date(today()) } },
    "a-favor": { ...confirmed, balance: { lt: 0 } },
  }[filters.estado];
  const where = {
    companyId,
    ...(pending && { ...confirmed, balance: { not: 0 } }),
    ...status,
    date: inDates(params),
    ...(filters.proveedor && { supplierId: filters.proveedor }),
    ...(filters.compra && { purchaseId: filters.compra }),
    ...matching(params, (q) => [
      { folio: contains(q) },
      { reference: contains(q) },
      { uuid: contains(q) },
      { supplierName: contains(q) },
      { purchase: { folio: contains(q) } },
    ]),
  };
  const [rows, total] = await Promise.all([
    db.supplierInvoice.findMany({
      where,
      include: { purchase: { select: { folio: true } } },
      orderBy: sortBy<Prisma.SupplierInvoiceOrderByWithRelationInput>(
        params,
        {
          folio: (folio) => ({ folio }),
          referencia: (reference) => ({ reference }),
          fecha: (date) => ({ date }),
          vence: (sort) => ({ dueDate: { sort, nulls: "last" } }),
          proveedor: (supplierName) => ({ supplierName }),
          total: (total) => ({ total }),
          saldo: (balance) => ({ balance }),
        },
        [pending ? { dueDate: "asc" } : { date: "desc" }, { createdAt: "desc" }, { id: "asc" }],
      ),
      ...pageArgs(params),
    }),
    db.supplierInvoice.count({ where }),
  ]);
  return {
    rows: rows.map((i) => ({
      id: i.id,
      folio: i.folio,
      reference: i.reference,
      date: dateLabel(i.date),
      dueDate: dateLabel(i.dueDate),
      supplier: i.supplierName,
      purchase: i.purchase.folio,
      status: i.status,
      total: formatMoney(i.total),
      balance: i.status === "CONFIRMED" ? formatMoney(i.balance) : undefined,
      overdue: i.balance.greaterThan(0) && dateText(i.dueDate) < today(),
    })),
    total,
  };
}

/** Lo que se le debe a cada proveedor según los días que lleva vencido, primero al que más. */
export async function listPayables({ companyId }: Ctx, params: ListParams) {
  const { estado } = params.filters;
  const late = Prisma.sql`COALESCE(${today()}::date - i."dueDate", 0)`;
  const sum = (where: Prisma.Sql) =>
    Prisma.sql`COALESCE(SUM(i."balance") FILTER (WHERE ${where}), 0)`;
  const owed = (from: number, to: number) =>
    sum(Prisma.sql`i."balance" > 0 AND ${late} BETWEEN ${from}::int AND ${to}::int`);
  const names = searches(params).map((q) => Prisma.sql`c."name" ILIKE ${likePattern(q)}`);
  const grouped = Prisma.sql`
    SELECT c."id", c."name", SUM(i."balance") AS balance,
      ${owed(-1e6, 0)} AS current, ${owed(1, 30)} AS d30, ${owed(31, 60)} AS d60,
      ${owed(61, 90)} AS d90, ${owed(91, 1e6)} AS older, ${sum(Prisma.sql`i."balance" < 0`)} AS credit
    FROM "SupplierInvoice" i JOIN "Contact" c ON c."id" = i."supplierId"
    WHERE i."companyId" = ${companyId} AND i."status" = 'CONFIRMED' AND i."balance" <> 0
      ${names.length ? Prisma.sql`AND (${Prisma.join(names, " OR ")})` : Prisma.empty}
    GROUP BY c."id", c."name"
    ${
      estado === "vencida"
        ? Prisma.sql`HAVING ${owed(1, 1e6)} > 0`
        : estado === "a-favor"
          ? Prisma.sql`HAVING ${sum(Prisma.sql`i."balance" < 0`)} < 0`
          : Prisma.empty
    }`;
  const column = (name: string) => (dir: string) => Prisma.raw(`${name} ${dir}`);
  const order = sortBy(
    params,
    {
      proveedor: column('"name"'),
      "por-vencer": column("current"),
      30: column("d30"),
      60: column("d60"),
      90: column("d90"),
      mas: column("older"),
      // Lo que está a favor es negativo.
      "a-favor": (dir) => Prisma.raw(`credit ${dir === "asc" ? "desc" : "asc"}`),
      saldo: column("balance"),
    },
    [Prisma.raw('balance DESC, "name", "id"')],
  );
  type Amount = "current" | "d30" | "d60" | "d90" | "older" | "credit" | "balance";
  const { skip, take } = pageArgs(params);
  const [rows, [{ total }]] = await Promise.all([
    db.$queryRaw<({ id: string; name: string } & Record<Amount, Decimal>)[]>`
      SELECT * FROM (${grouped}) g ORDER BY ${Prisma.join(order)} LIMIT ${take} OFFSET ${skip}`,
    db.$queryRaw<{ total: number }[]>`SELECT COUNT(*)::int AS total FROM (${grouped}) g`,
  ]);
  const amount = (value: Decimal) => (value.isZero() ? "" : formatMoney(value));
  return {
    rows: rows.map((r) => ({
      id: r.id,
      name: r.name,
      current: amount(r.current),
      d30: amount(r.d30),
      d60: amount(r.d60),
      d90: amount(r.d90),
      older: amount(r.older),
      credit: amount(r.credit.negated()),
      balance: formatMoney(r.balance),
    })),
    total,
  };
}

/** Totales de lo que se debe, a todos o a un proveedor, lo vencido y lo que hay a favor. */
export async function payableSummary({ companyId }: Ctx, supplierId?: string) {
  const sum = async (where: Prisma.SupplierInvoiceWhereInput) =>
    (
      await db.supplierInvoice.aggregate({
        where: { companyId, supplierId, status: "CONFIRMED", ...where },
        _sum: { balance: true },
      })
    )._sum.balance ?? zero;
  const [owed, overdue, credit] = await Promise.all([
    sum({ balance: { gt: 0 } }),
    sum({ balance: { gt: 0 }, dueDate: { lt: new Date(today()) } }),
    sum({ balance: { lt: 0 } }),
  ]);
  return {
    owed: formatMoney(owed),
    overdue: overdue.isZero() ? "" : formatMoney(overdue),
    credit: credit.isZero() ? "" : formatMoney(credit.negated()),
  };
}

/** Cuántas facturas tiene un proveedor o una compra. */
export const countInvoices = (
  { companyId }: Ctx,
  of: { supplierId: string } | { purchaseId: string },
) => db.supplierInvoice.count({ where: { companyId, ...of } });

/** Recepciones sin factura y con algo que facturar. */
const unbilled = (companyId: string) => Prisma.sql`
  FROM "Receipt" r JOIN "Purchase" p ON p."id" = r."purchaseId"
  WHERE r."companyId" = ${companyId} AND r."cancelledAt" IS NULL
    AND NOT EXISTS (
      SELECT 1 FROM "SupplierInvoiceReceipt" ir
      JOIN "SupplierInvoice" i ON i."id" = ir."invoiceId"
      WHERE ir."receiptId" = r."id" AND i."status" <> 'CANCELLED'
    )
    AND EXISTS (
      SELECT 1 FROM "ReceiptLine" l
      WHERE l."receiptId" = r."id" AND l."unitCost" > 0 AND l."quantity" > COALESCE((
        SELECT SUM(x."quantity") FROM "PurchaseReturnLine" x
        JOIN "PurchaseReturn" pr ON pr."id" = x."returnId"
        WHERE x."receiptLineId" = l."id" AND pr."cancelledAt" IS NULL
      ), 0)
    )`;

/** Lo recibido que el proveedor aún no factura, de lo más antiguo a lo más reciente. */
export async function listUnbilled({ companyId }: Ctx, params: ListParams) {
  const { skip, take } = pageArgs(params);
  const found = searches(params).map((q) => {
    const like = likePattern(q);
    return Prisma.sql`r."folio" ILIKE ${like} OR r."reference" ILIKE ${like}
      OR p."folio" ILIKE ${like} OR p."supplierName" ILIKE ${like}`;
  });
  const from = Prisma.sql`${unbilled(companyId)} ${
    found.length ? Prisma.sql`AND (${Prisma.join(found, " OR ")})` : Prisma.empty
  }`;
  const [ids, [{ total }]] = await Promise.all([
    db.$queryRaw<{ id: string }[]>`SELECT r."id" ${from}
      ORDER BY r."createdAt", r."id" LIMIT ${take} OFFSET ${skip}`,
    db.$queryRaw<{ total: number }[]>`SELECT COUNT(*)::int AS total ${from}`,
  ]);
  const receipts = await db.receipt.findMany({
    where: { companyId, id: { in: ids.map((r) => r.id) } },
    include: { ...receivedLines, purchase: true },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  return {
    rows: receipts.map((r) => ({
      id: r.id,
      purchaseId: r.purchaseId,
      folio: r.folio,
      date: formatDateTime(r.createdAt),
      supplier: r.purchase.supplierName,
      purchase: r.purchase.folio,
      reference: r.reference,
      total: formatMoney(receivedAmounts(r.lines).total),
    })),
    total,
  };
}

/** Recepciones de una compra que se pueden facturar, más las que `invoiceId` ya cubre. */
export async function billableReceipts({ companyId }: Ctx, purchaseId: string, invoiceId = "") {
  const free = await db.$queryRaw<{ id: string }[]>`
    SELECT r."id" ${unbilled(companyId)} AND p."id" = ${purchaseId}`;
  const receipts = await db.receipt.findMany({
    where: {
      companyId,
      purchaseId,
      OR: [{ id: { in: free.map((r) => r.id) } }, { invoices: { some: { invoiceId } } }],
    },
    include: receivedLines,
    orderBy: { createdAt: "asc" },
  });
  return receipts.map((r) => {
    const { total } = receivedAmounts(r.lines);
    return {
      value: r.id,
      label: `${r.folio} · ${formatMoney(total)}`,
      total: total.toFixed(2),
      reference: r.reference,
    };
  });
}

/** Compra confirmada desde la que se registra una factura. */
export const invoicedPurchase = ({ companyId }: Ctx, id: string) =>
  db.purchase.findFirst({
    where: { id, companyId, status: "CONFIRMED" },
    select: { id: true, folio: true, supplierName: true },
  });

export async function getInvoice({ companyId }: Ctx, id: string) {
  const i = await db.supplierInvoice.findFirst({
    where: { id, companyId },
    include: {
      purchase: { select: { folio: true } },
      receipts: {
        include: { receipt: { include: receivedLines } },
        orderBy: { receipt: { createdAt: "asc" } },
      },
      credits: { orderBy: { createdAt: "asc" } },
      payments: { include: { payment: true }, orderBy: { payment: { createdAt: "asc" } } },
    },
  });
  if (!i) return null;
  const { confirmedAt } = i;
  const credited = i.credits
    .filter((c) => !c.cancelledAt)
    .reduce((sum, c) => sum.plus(c.amount), zero);
  // Lo devuelto después de confirmar necesita su nota de crédito.
  const after = confirmedAt
    ? await db.receiptLine.findMany({
        where: { companyId, receiptId: { in: i.receipts.map((r) => r.receiptId) } },
        include: {
          purchaseLine: true,
          returns: { where: { return: { cancelledAt: null, createdAt: { gt: confirmedAt } } } },
        },
      })
    : [];
  const missing = Decimal.min(returnedAmount(after), i.total).minus(credited);
  const difference = i.total.minus(i.expected);
  const values: InvoiceValues = {
    receiptIds: i.receipts.map((r) => r.receiptId),
    reference: i.reference,
    uuid: i.uuid ?? "",
    date: dateText(i.date),
    total: decimalText(i.total),
    differenceReason: i.differenceReason,
    notes: i.notes,
  };
  return {
    id: i.id,
    folio: i.folio,
    status: i.status,
    supplierId: i.supplierId,
    supplier: i.supplierName,
    purchaseId: i.purchaseId,
    purchase: i.purchase.folio,
    reference: i.reference,
    uuid: i.uuid,
    date: dateLabel(i.date),
    dueDate: dateLabel(i.dueDate),
    overdue: i.balance.greaterThan(0) && dateText(i.dueDate) < today(),
    expected: formatMoney(i.expected),
    difference: difference.isZero() ? "" : formatMoney(difference),
    differenceReason: i.differenceReason,
    total: formatMoney(i.total),
    balance: formatMoney(i.balance.abs()),
    balanceSign: i.balance.comparedTo(0),
    /** Lo que aún admite en notas de crédito. */
    creditable: formatMoney(i.total.minus(credited)),
    canCredit: i.status === "CONFIRMED" && credited.lessThan(i.total),
    missingCredit: missing.greaterThan(0)
      ? { label: formatMoney(missing), value: missing.toFixed(2) }
      : null,
    notes: i.notes,
    values,
    receipts: i.receipts.map(({ receipt: r }) => ({
      id: r.id,
      folio: r.folio,
      date: formatDateTime(r.createdAt),
      reference: r.reference,
    })),
    credits: i.credits.map((c) => ({
      id: c.id,
      folio: c.folio,
      reference: c.reference,
      date: dateLabel(c.date),
      reason: c.reason,
      amount: formatMoney(c.amount),
      cancelled: !!c.cancelledAt,
    })),
    payments: i.payments.map(({ payment: p, amount }) => ({
      id: p.id,
      folio: p.folio,
      date: dateLabel(p.date),
      method: PAYMENT_METHODS[p.method],
      reference: p.reference,
      amount: formatMoney(amount),
      cancelled: !!p.cancelledAt,
    })),
  };
}

/** Facturas de un proveedor con algo por pagar o a favor, para armar un pago. */
export async function payableInvoices({ companyId }: Ctx, supplierId: string) {
  const invoices = await db.supplierInvoice.findMany({
    where: { companyId, supplierId, status: "CONFIRMED", balance: { not: 0 } },
    orderBy: [{ dueDate: "asc" }, { createdAt: "asc" }],
  });
  return invoices.map((i) => ({
    id: i.id,
    label: `${i.reference} · ${i.folio}`,
    dueDate: dateLabel(i.dueDate),
    credit: i.balance.isNegative(),
    balance: i.balance.abs().toFixed(2),
    balanceLabel: formatMoney(i.balance.abs()),
  }));
}

/** Proveedores con facturas pendientes, primero al que más se le debe. */
export async function pendingSuppliers({ companyId }: Ctx) {
  const owed = await db.supplierInvoice.groupBy({
    by: ["supplierId"],
    where: { companyId, status: "CONFIRMED", balance: { not: 0 } },
    _sum: { balance: true },
    _count: true,
    orderBy: { _sum: { balance: "desc" } },
  });
  const suppliers = await db.contact.findMany({
    where: { companyId, id: { in: owed.map((o) => o.supplierId) } },
    select: { id: true, name: true },
  });
  return owed.map((o) => ({
    id: o.supplierId,
    name: suppliers.find((s) => s.id === o.supplierId)!.name,
    invoices: o._count,
    balance: formatMoney(o._sum.balance ?? zero),
  }));
}

export const getSupplier = ({ companyId }: Ctx, id: string) =>
  db.contact.findFirst({ where: { id, companyId }, select: { id: true, name: true } });

/** Cero solo compensó facturas; negativo es dinero que regresó. */
const paymentKind = (amount: Decimal) =>
  amount.isZero() ? "Compensación" : amount.isNegative() ? "Reembolso" : "Pago";

export async function listPayments({ companyId }: Ctx, params: ListParams) {
  const { filters } = params;
  const where = {
    companyId,
    ...(filters.estado === "anulados" ? { NOT: { cancelledAt: null } } : { cancelledAt: null }),
    date: inDates(params),
    ...(filters.proveedor && { supplierId: filters.proveedor }),
    ...matching(params, (q) => [
      { folio: contains(q) },
      { supplierName: contains(q) },
      { reference: contains(q) },
      {
        lines: {
          some: { invoice: { OR: [{ folio: contains(q) }, { reference: contains(q) }] } },
        },
      },
    ]),
  };
  const [rows, total] = await Promise.all([
    db.supplierPayment.findMany({
      where,
      orderBy: sortBy<Prisma.SupplierPaymentOrderByWithRelationInput>(
        params,
        {
          folio: (folio) => ({ folio }),
          fecha: (date) => ({ date }),
          proveedor: (supplierName) => ({ supplierName }),
          importe: (amount) => ({ amount }),
        },
        [{ date: "desc" }, { createdAt: "desc" }, { id: "asc" }],
      ),
      ...pageArgs(params),
    }),
    db.supplierPayment.count({ where }),
  ]);
  return {
    rows: rows.map((p) => ({
      id: p.id,
      folio: p.folio,
      date: dateLabel(p.date),
      supplier: p.supplierName,
      kind: paymentKind(p.amount),
      method: p.amount.isZero() ? "" : PAYMENT_METHODS[p.method],
      reference: p.reference,
      amount: formatMoney(p.amount),
    })),
    total,
  };
}

export async function getPayment({ companyId }: Ctx, id: string) {
  const p = await db.supplierPayment.findFirst({
    where: { id, companyId },
    include: { lines: { include: { invoice: true }, orderBy: { invoice: { folio: "asc" } } } },
  });
  return (
    p && {
      id: p.id,
      folio: p.folio,
      date: dateLabel(p.date),
      supplierId: p.supplierId,
      supplier: p.supplierName,
      kind: paymentKind(p.amount),
      method: p.amount.isZero() ? "" : PAYMENT_METHODS[p.method],
      reference: p.reference,
      amount: formatMoney(p.amount),
      cancelled: !!p.cancelledAt,
      lines: p.lines.map((l) => ({
        id: l.invoiceId,
        folio: l.invoice.folio,
        reference: l.invoice.reference,
        date: dateLabel(l.invoice.date),
        amount: formatMoney(l.amount),
      })),
    }
  );
}
