import "server-only";
import { openedBranch } from "@/core/branch";
import type { Ctx } from "@/core/context";
import { dateLabel, formatDateTime, showDate, today } from "@/core/dates";
import { db } from "@/core/db";
import { contains, inDays, matching, pageArgs, sortBy, type ListParams } from "@/core/list";
import { UserError } from "@/core/errors";
import { formatMoney } from "@/core/money";
import { can } from "@/core/permissions";
import type { Prisma } from "@/generated/prisma/client";
import type { Cfdi } from "./cfdi";
import {
  complementOf,
  creditInvoice,
  draft,
  draftGlobal,
  globalInvoice,
  globalPeriod,
  globalSales,
  globalTotal,
  isLive,
  mainInvoice,
  sameTarget,
  type Target,
} from "./drafts";
import { paymentOf } from "./payment-cfdi";
import type { GlobalInput } from "./schemas";
import { tooOld } from "./stamping";
import type { Stamp } from "./sw";

export async function listSaleInvoices({ companyId }: Ctx, params: ListParams) {
  const { filters } = params;
  const status = {
    timbrada: { status: "STAMPED" as const },
    pendiente: { status: { in: ["PENDING" as const, "CANCELLING" as const] } },
    rechazada: { status: "REJECTED" as const },
    cancelada: { status: "CANCELLED" as const },
  }[filters.estado];
  const kind = {
    factura: "SALE" as const,
    complemento: "PAYMENT" as const,
    nota: "CREDIT" as const,
    global: "GLOBAL" as const,
  }[filters.tipo];
  const where = {
    companyId,
    ...status,
    // Los traslados se ven en su viaje.
    kind: kind ?? { not: "WAYBILL" as const },
    sentAt: inDays(params),
    ...matching(params, (q) => [
      { folio: contains(q) },
      { customerName: contains(q) },
      { customerTaxId: contains(q) },
      { uuid: contains(q) },
      { sale: { folio: contains(q) } },
      { sales: { some: { sale: { folio: contains(q) } } } },
      { payment: { folio: contains(q) } },
      { payment: { lines: { some: { sale: { folio: contains(q) } } } } },
    ]),
  };
  const [rows, total] = await Promise.all([
    db.saleInvoice.findMany({
      where,
      include: {
        sale: { select: { folio: true } },
        payment: { select: { folio: true } },
        _count: { select: { sales: true } },
      },
      orderBy: sortBy<Prisma.SaleInvoiceOrderByWithRelationInput>(
        params,
        {
          folio: (folio) => ({ folio }),
          fecha: (sentAt) => ({ sentAt }),
          cliente: (customerName) => ({ customerName }),
          total: (total) => ({ total }),
        },
        [{ sentAt: "desc" }, { id: "asc" }],
      ),
      ...pageArgs(params),
    }),
    db.saleInvoice.count({ where }),
  ]);
  return {
    rows: rows.map((i) => ({
      id: i.id,
      folio: i.folio,
      date: formatDateTime(i.sentAt),
      kind: i.kind,
      /** Un complemento de pago no lleva. */
      method: (JSON.parse(i.payload) as Cfdi).MetodoPago,
      origin: i.sale?.folio ?? i.payment?.folio ?? `${i._count.sales} ventas`,
      customer: i.customerName,
      taxId: i.customerTaxId,
      status: i.status,
      total: formatMoney(i.total),
    })),
    total,
  };
}

/**
 * Sin permiso de ver Facturación solo se abren los comprobantes de las ventas de su sucursal,
 * y quien solo usa la caja, los de las ventas de caja.
 */
function opened(ctx: Ctx): Prisma.SaleInvoiceWhereInput {
  const kind = { not: "WAYBILL" as const };
  if (can(ctx.permissions, "saleInvoice.read")) return { kind };
  const warehouse = openedBranch(ctx);
  if (can(ctx.permissions, "sale.read")) return { kind, sale: { is: { warehouse } } };
  const isTicket = can(ctx.permissions, "pos.use") ? { not: null } : { in: [] };
  return { kind, sale: { is: { warehouse, shiftId: isTicket } } };
}

/** En qué va la factura de una venta de caja. */
export async function ticketInvoice({ companyId }: Ctx, saleId: string) {
  const all = await db.saleInvoice.findMany({
    where: {
      companyId,
      OR: [
        { saleId, kind: "SALE" },
        { kind: "GLOBAL", sales: { some: { saleId } } },
      ],
    },
    orderBy: { createdAt: "desc" },
  });
  const own = all.filter((i) => i.kind === "SALE");
  const i = all.find(isLive) ?? own[0];
  return (
    i && {
      id: i.id,
      folio: i.folio,
      isGlobal: i.kind === "GLOBAL",
      status: i.status,
      message: i.message,
      stamped: i.status === "STAMPED",
      hasXml: !!i.xml,
      canResend: i.status === "PENDING" && !tooOld(i.sentAt),
    }
  );
}

/** Comprobantes de una venta y los que se pueden timbrar. */
export async function saleInvoices(ctx: Ctx, saleId: string) {
  const { companyId } = ctx;
  const all = can(ctx.permissions, "saleInvoice.read");
  const sale = await db.sale.findFirstOrThrow({
    where: { id: saleId, companyId },
    include: {
      invoices: { orderBy: { createdAt: "asc" } },
      globals: { include: { invoice: true } },
      returns: { where: { cancelledAt: null } },
      payments: { include: { payment: { include: { invoices: true } } } },
    },
  });
  const link = (i: { id: string; folio: string }) => ({
    href: `/facturas/${i.id}`,
    label: i.folio,
  });
  const main = mainInvoice(sale);
  const inGlobal = main ? undefined : globalInvoice(sale);
  const onCredit = creditInvoice(sale);
  return {
    links: [
      ...sale.invoices
        .filter((i) => i.kind === "SALE")
        .map((i) => ({ ...link(i), label: `Factura ${i.folio}` })),
      ...(all ? sale.globals : []).map(({ invoice }) => ({
        ...link(invoice),
        label: `Factura global ${invoice.folio}`,
      })),
    ],
    canInvoice:
      sale.status === "CONFIRMED" &&
      !sale.invoices.some((i) => i.kind === "SALE" && isLive(i)) &&
      !sale.globals.some((g) => isLive(g.invoice)) &&
      sale.returns.reduce((left, r) => left.minus(r.total), sale.total).greaterThan(0),
    /** Por cobro o devolución: su comprobante, o dónde timbrarlo si lo necesita. */
    payment: (id: string) => {
      const { payment } = sale.payments.find((l) => l.paymentId === id)!;
      const found = main && complementOf(payment.invoices, main.uuid!);
      return {
        // El complemento puede pagar ventas de otras sucursales.
        invoice: found && { ...link(found), href: all ? link(found).href : undefined },
        stampHref: onCredit ? `/cobros/${id}/complemento` : undefined,
      };
    },
    return: (id: string) => {
      const found = sale.invoices.findLast((i) => i.returnId === id && isLive(i));
      return {
        invoice: found && link(found),
        stampHref:
          main || (inGlobal && !inGlobal.returnIds.includes(id))
            ? `/ventas/${saleId}/nota/${id}`
            : undefined,
      };
    },
  };
}

/** Cobros vigentes que cubren una factura en parcialidades y no tienen su complemento. */
export async function missingComplements({ companyId }: Ctx) {
  const rows = await db.$queryRaw<{ id: string }[]>`
    SELECT DISTINCT p."id"
    FROM "Payment" p
    JOIN "PaymentLine" l ON l."paymentId" = p."id"
    JOIN "SaleInvoice" i ON i."saleId" = l."saleId" AND i."kind" = 'SALE' AND i."status" = 'STAMPED'
      AND i."payload"::jsonb ->> 'MetodoPago' = 'PPD'
    WHERE p."companyId" = ${companyId} AND p."cancelledAt" IS NULL AND p."amount" > 0
      AND NOT EXISTS (
        SELECT 1 FROM "SaleInvoice" c
        WHERE c."paymentId" = p."id" AND c."status" NOT IN ('REJECTED', 'CANCELLED')
          AND position(i."uuid" IN c."payload") > 0
      )`;
  return new Set(rows.map((r) => r.id));
}

/** Los complementos de un cobro, también los cancelados. */
export const paymentInvoices = ({ companyId }: Ctx, paymentId: string) =>
  db.saleInvoice.findMany({
    where: { companyId, paymentId },
    select: { id: true, folio: true, status: true },
    orderBy: { createdAt: "asc" },
  });

/** Forma de pago del SAT; vacía si hay que elegirla. */
const FORMS = {
  CASH: "01",
  CHECK: "02",
  TRANSFER: "03",
  CREDIT_CARD: "04",
  DEBIT_CARD: "28",
  CARD: "",
  OTHER: "",
};

type Paid = { amount: Prisma.Decimal; payment: { method: keyof typeof FORMS } };

/** El SAT pide la forma con la que se cubrió la mayor cantidad, sumando sus cobros. */
function mainForm(payments: Paid[]) {
  const sums = new Map<keyof typeof FORMS, Prisma.Decimal>();
  for (const { amount, payment } of payments)
    sums.set(payment.method, amount.plus(sums.get(payment.method) ?? 0));
  const [main] = [...sums].sort(([, a], [, b]) => b.abs().comparedTo(a.abs()));
  return main && FORMS[main[0]];
}

/** De dónde sale lo que se va a timbrar. */
async function subject(companyId: string, target: Target) {
  if (target.kind === "PAYMENT") {
    const payment = await db.payment.findFirst({
      where: { id: target.paymentId, companyId, cancelledAt: null },
      include: { customer: true, invoices: true },
    });
    return (
      payment && {
        ...payment,
        trail: [
          { href: "/cobros", label: "Cobros" },
          { href: `/cobros/${payment.id}`, label: payment.folio },
        ],
        owed: false,
        cfdiUse: null,
        paymentForm: FORMS[payment.method],
      }
    );
  }
  const sale = await db.sale.findFirst({
    where: { id: target.saleId, companyId, status: "CONFIRMED" },
    include: {
      customer: true,
      invoices: true,
      payments: {
        where: { payment: { cancelledAt: null } },
        orderBy: { amount: "desc" },
        include: { payment: true },
      },
    },
  });
  if (!sale) return null;
  const form = mainForm(
    target.kind === "SALE" ? sale.payments : sale.payments.filter((p) => p.amount.isNegative()),
  );
  return {
    ...sale,
    trail: [
      { href: "/ventas", label: "Ventas" },
      { href: `/ventas/${sale.id}`, label: sale.folio },
    ],
    owed: target.kind === "SALE" && sale.balance.greaterThan(0),
    paymentForm:
      form ??
      // Sin reembolso, la nota solo baja lo que se debía: el SAT propone condonación.
      (target.kind === "CREDIT" && !sale.balance.isNegative() ? "15" : ""),
  };
}

/** Lo que se va a timbrar y lo que le falta. */
export async function invoicePreview({ companyId }: Ctx, target: Target) {
  const from = await subject(companyId, target);
  if (!from) return null;
  const replaced = from.invoices.find((i) => i.id === target.replacesId && sameTarget(target, i));
  if (target.replacesId && !replaced) return null;
  const result = await draft(db, companyId, target, {
    folio: "BORRADOR-0",
    cfdiUse: "",
    paymentForm: "",
  }).catch((error) => {
    if (error instanceof UserError) return error.message;
    throw error;
  });
  const previous = replaced && (JSON.parse(replaced.payload) as Cfdi);
  const failed = typeof result === "string";
  return {
    trail: from.trail,
    customerId: from.customerId,
    replaced: replaced?.folio,
    owed: from.owed,
    error: failed ? result : undefined,
    missing: failed ? [] : result.missing,
    cfdi: failed ? undefined : result.cfdi,
    documents: failed ? [] : documentRows(result.cfdi),
    total: failed ? "" : formatMoney(result.total),
    values: {
      // Una sustitución repite el que se timbró; para lo demás, el que pidió en la venta.
      cfdiUse: previous?.Receptor.UsoCFDI ?? from.cfdiUse ?? from.customer.cfdiUse ?? "",
      paymentForm: from.paymentForm,
    },
  };
}

/** Las facturas que cubre un complemento. */
const documentRows = (cfdi: Cfdi) =>
  (paymentOf(cfdi)?.DoctoRelacionado ?? []).map((d) => ({
    uuid: d.IdDocumento,
    folio: [d.Serie, d.Folio].join(d.Serie.includes("-") ? "-" : "/"),
    installment: d.NumParcialidad,
    before: formatMoney(d.ImpSaldoAnt),
    paid: formatMoney(d.ImpPagado),
    left: formatMoney(d.ImpSaldoInsoluto),
  }));

/** Las ventas de un periodo que irían en la factura global. */
export async function globalPreview(
  { companyId }: Ctx,
  { periodicity, day }: Pick<GlobalInput, "periodicity" | "day">,
) {
  const period = globalPeriod(periodicity, day);
  let error = period.to > today() ? "El periodo todavía no termina." : undefined;
  const sales = await globalSales(db, companyId, period).catch((e) => {
    if (!(e instanceof UserError)) throw e;
    error = e.message;
    return [];
  });
  const total = globalTotal(sales);
  const { missing } = await draftGlobal(db, companyId, sales, {
    folio: "BORRADOR-0",
    paymentForm: "",
    periodicity,
    from: period.from,
  });
  const largest = sales.reduce<(typeof sales)[number] | undefined>(
    (best, s) => (best && best.total.gte(s.total) ? best : s),
    undefined,
  );
  return {
    from: showDate(period.from),
    to: showDate(period.to),
    error,
    missing: sales.length ? missing : [],
    total: formatMoney(total),
    expected: total.toFixed(2),
    paymentForm: mainForm(largest?.sale.payments ?? []) ?? "",
    sales: sales.map((s) => ({
      id: s.sale.id,
      folio: s.sale.folio,
      date: dateLabel(s.sale.date),
      customer: s.sale.customerName,
      total: formatMoney(s.total),
    })),
  };
}

/** Factura con los datos que se enviaron, no con los actuales del cliente o los productos. */
export async function getSaleInvoice(ctx: Ctx, id: string) {
  const i = await db.saleInvoice.findFirst({
    where: { id, companyId: ctx.companyId, ...opened(ctx) },
    include: {
      sale: true,
      payment: true,
      replaces: true,
      replacements: true,
      sales: { include: { sale: true }, orderBy: { sale: { folio: "asc" } } },
    },
  });
  if (!i) return null;
  const replacement = i.replacements.find(isLive);
  return {
    id: i.id,
    folio: i.folio,
    kind: i.kind,
    status: i.status,
    test: i.environment === "test",
    origin: i.sale
      ? { href: `/ventas/${i.saleId}`, label: `Venta ${i.sale.folio}` }
      : i.payment && { href: `/cobros/${i.paymentId}`, label: `Cobro ${i.payment.folio}` },
    /** Dónde se timbra otra vez, corregido o para sustituirlo. */
    stampHref:
      i.kind === "GLOBAL"
        ? `/facturas/global?periodo=${(JSON.parse(i.payload) as Cfdi).InformacionGlobal!.Periodicidad}&desde=${i.dateFrom!.toISOString().slice(0, 10)}`
        : i.kind === "PAYMENT"
          ? `/cobros/${i.paymentId}/complemento`
          : `/ventas/${i.saleId}/${i.kind === "SALE" ? "factura" : `nota/${i.returnId}`}`,
    period: i.dateFrom && `${dateLabel(i.dateFrom)} al ${dateLabel(i.dateTo)}`,
    sales: i.sales.map((s) => ({
      id: s.saleId,
      folio: s.sale.folio,
      date: dateLabel(s.sale.date),
      customer: s.sale.customerName,
      total: formatMoney(s.total),
    })),
    total: formatMoney(i.total),
    sentAt: formatDateTime(i.sentAt),
    stampedAt: i.stampedAt && formatDateTime(i.stampedAt),
    cancelledAt: i.cancelledAt && formatDateTime(i.cancelledAt),
    uuid: i.uuid,
    message: i.message,
    cancelReason: i.cancelReason,
    cancelNote: i.cancelNote,
    replaces: i.replaces && { id: i.replaces.id, folio: i.replaces.folio },
    replacement: replacement && {
      id: replacement.id,
      folio: replacement.folio,
      stamped: replacement.status === "STAMPED",
    },
    hasXml: !!i.xml,
    hasReceipt: !!i.receipt,
    /** Ya no es seguro repetir el envío. */
    tooOld: i.status === "PENDING" && tooOld(i.sentAt),
    cfdi: JSON.parse(i.payload) as Cfdi,
    payment: paymentOf(JSON.parse(i.payload) as Cfdi),
    documents: documentRows(JSON.parse(i.payload) as Cfdi),
    stamp: i.stamp as Stamp,
  };
}

/** XML timbrado o acuse de cancelación, para descargarlo. */
export const fileOf = (folio: string, content: string, receipt: boolean) => ({
  name: `${folio.replaceAll("/", "-")}${receipt ? "-acuse" : ""}.xml`,
  content,
});

export async function invoiceFile(ctx: Ctx, id: string, receipt: boolean) {
  const i = await db.saleInvoice.findFirst({
    where: { id, companyId: ctx.companyId, ...opened(ctx) },
  });
  const content = receipt ? i?.receipt : i?.xml;
  return i && content ? fileOf(i.folio, content, receipt) : null;
}
