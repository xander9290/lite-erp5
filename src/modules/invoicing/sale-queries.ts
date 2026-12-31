import "server-only";
import type { Ctx } from "@/core/context";
import { dateLabel, formatDateTime, showDate, today } from "@/core/dates";
import { db } from "@/core/db";
import { contains, inDays, pageArgs, sortBy, type ListParams } from "@/core/list";
import { UserError } from "@/core/errors";
import { formatMoney } from "@/core/money";
import type { Prisma } from "@/generated/prisma/client";
import type { Cfdi } from "./cfdi";
import {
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
  const { q, filters } = params;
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
    kind,
    sentAt: inDays(params),
    ...(q && {
      OR: [
        { folio: contains(q) },
        { customerName: contains(q) },
        { customerTaxId: contains(q) },
        { uuid: contains(q) },
        { sale: { folio: contains(q) } },
        { sales: { some: { sale: { folio: contains(q) } } } },
      ],
    }),
  };
  const [rows, total] = await Promise.all([
    db.saleInvoice.findMany({
      where,
      include: { sale: { select: { folio: true } }, _count: { select: { sales: true } } },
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
      sale: i.sale?.folio ?? `${i._count.sales} ventas`,
      customer: i.customerName,
      taxId: i.customerTaxId,
      status: i.status,
      total: formatMoney(i.total),
    })),
    total,
  };
}

/** Comprobantes de una venta y los que se pueden timbrar. */
export async function saleInvoices({ companyId }: Ctx, saleId: string) {
  const sale = await db.sale.findFirstOrThrow({
    where: { id: saleId, companyId },
    include: {
      invoices: { orderBy: { createdAt: "asc" } },
      globals: { include: { invoice: true } },
      returns: { where: { cancelledAt: null } },
    },
  });
  const link = (i: { id: string; folio: string }) => ({
    href: `/facturas/${i.id}`,
    label: i.folio,
  });
  const main = mainInvoice(sale);
  const inGlobal = main ? undefined : globalInvoice(sale);
  const onCredit = main && (JSON.parse(main.payload) as Cfdi).MetodoPago === "PPD";
  const current = (key: "paymentId" | "returnId", id: string) => {
    const found = sale.invoices.findLast((i) => i[key] === id && isLive(i));
    return found && link(found);
  };
  return {
    links: [
      ...sale.invoices
        .filter((i) => i.kind === "SALE")
        .map((i) => ({ ...link(i), label: `Factura ${i.folio}` })),
      ...sale.globals.map(({ invoice }) => ({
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
    payment: (id: string) => ({
      invoice: current("paymentId", id),
      stampHref: onCredit ? `/ventas/${saleId}/complemento/${id}` : undefined,
    }),
    return: (id: string) => ({
      invoice: current("returnId", id),
      stampHref:
        main || (inGlobal && !inGlobal.returnIds.includes(id))
          ? `/ventas/${saleId}/nota/${id}`
          : undefined,
    }),
  };
}

/** Forma de pago del SAT; con tarjeta u otra hay que elegirla. */
const FORMS = { CASH: "01", TRANSFER: "03", CHECK: "02", CARD: "", OTHER: "" };

/** Lo que se va a timbrar de una venta y lo que le falta. */
export async function invoicePreview({ companyId }: Ctx, target: Target) {
  const sale = await db.sale.findFirst({
    where: { id: target.saleId, companyId, status: "CONFIRMED" },
    include: {
      customer: true,
      invoices: true,
      payments: { where: { cancelledAt: null }, orderBy: { amount: "desc" } },
    },
  });
  if (!sale) return null;
  const replaced = sale.invoices.find((i) => i.id === target.replacesId && sameTarget(target, i));
  if (target.replacesId && !replaced) return null;
  const result = await draft(db, companyId, target, {
    folio: "BORRADOR-0",
    cfdiUse: "",
    paymentForm: "",
  }).catch((error) => {
    if (error instanceof UserError) return error.message;
    throw error;
  });
  const owed = target.kind === "SALE" && sale.balance.greaterThan(0);
  const { payments } = sale;
  // El SAT pide la del cobro mayor cuando hubo varios.
  const payment =
    target.kind === "PAYMENT"
      ? payments.find((p) => p.id === target.paymentId)
      : target.kind === "SALE"
        ? payments[0]
        : payments.findLast((p) => p.amount.isNegative());
  const previous = replaced && (JSON.parse(replaced.payload) as Cfdi);
  return {
    sale: sale.folio,
    customerId: sale.customerId,
    replaced: replaced?.folio,
    owed,
    error: typeof result === "string" ? result : undefined,
    missing: typeof result === "string" ? [] : result.missing,
    cfdi: typeof result === "string" ? undefined : result.cfdi,
    total: typeof result === "string" ? "" : formatMoney(result.total),
    values: {
      cfdiUse: sale.customer.cfdiUse ?? previous?.Receptor.UsoCFDI ?? "",
      paymentForm: payment
        ? FORMS[payment.method]
        : // Sin reembolso, la nota solo baja lo que se debía: el SAT propone condonación.
          target.kind === "CREDIT" && !sale.balance.isNegative()
          ? "15"
          : "",
    },
  };
}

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
  const payment = largest?.sale.payments.reduce<(typeof largest.sale.payments)[number] | undefined>(
    (best, p) => (best && best.amount.gte(p.amount) ? best : p),
    undefined,
  );
  return {
    from: showDate(period.from),
    to: showDate(period.to),
    error,
    missing: sales.length ? missing : [],
    total: formatMoney(total),
    expected: total.toFixed(2),
    paymentForm: payment ? FORMS[payment.method] : "",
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
export async function getSaleInvoice({ companyId }: Ctx, id: string) {
  const i = await db.saleInvoice.findFirst({
    where: { id, companyId },
    include: {
      sale: true,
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
    saleId: i.saleId,
    sale: i.sale?.folio,
    /** Dónde se timbra otra vez, corregido o para sustituirlo. */
    stampHref:
      i.kind === "GLOBAL"
        ? `/facturas/global?periodo=${(JSON.parse(i.payload) as Cfdi).InformacionGlobal!.Periodicidad}&desde=${i.dateFrom!.toISOString().slice(0, 10)}`
        : `/ventas/${i.saleId}/${
            i.kind === "SALE"
              ? "factura"
              : i.kind === "PAYMENT"
                ? `complemento/${i.paymentId}`
                : `nota/${i.returnId}`
          }`,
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
    stamp: i.stamp as Stamp,
  };
}

/** XML timbrado o acuse de cancelación, para descargarlo. */
export async function invoiceFile({ companyId }: Ctx, id: string, receipt: boolean) {
  const i = await db.saleInvoice.findFirst({ where: { id, companyId } });
  const content = receipt ? i?.receipt : i?.xml;
  return i && content ? { name: `${i.folio}${receipt ? "-acuse" : ""}.xml`, content } : null;
}
