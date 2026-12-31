import "server-only";
import type { Tx } from "@/core/db";
import { addDays, addMonths, dateText } from "@/core/dates";
import { UserError } from "@/core/errors";
import { Decimal } from "@/core/money";
import type { Periodicity } from "@/core/sat";
import type { Prisma, SaleInvoice, SaleInvoiceStatus } from "@/generated/prisma/client";
import {
  buildCfdi,
  mergeTaxes,
  mixedMessage,
  mixesIeps,
  splitTotal,
  type Cfdi,
  type Customer,
  type LineTax,
} from "./cfdi";
import { buildPaymentCfdi, paymentOf } from "./payment-cfdi";
import type { StampInput } from "./schemas";
import { swEnvironment } from "./sw";

const localTime = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "America/Mexico_City",
  dateStyle: "short",
  timeStyle: "medium",
});
/** Hora de México, como "2026-12-31T09:30:00". */
const local = (date: Date) => localTime.format(date).replace(" ", "T");

export const isLive = (i: { status: SaleInvoiceStatus }) =>
  i.status !== "REJECTED" && i.status !== "CANCELLED";
/** Se timbró y sigue contando para el SAT. */
export const isStamped = (i: { status: SaleInvoiceStatus }) =>
  i.status === "STAMPED" || i.status === "CANCELLING";

/** Qué se timbra de una venta; con `replacesId`, para sustituir otro del mismo tipo. */
export type Target = { saleId: string; replacesId: string | null } & (
  { kind: "SALE" } | { kind: "PAYMENT"; paymentId: string } | { kind: "CREDIT"; returnId: string }
);

/** Los comprobantes de lo mismo, vigentes o no. */
export const sameTarget = (t: Target, i: Pick<SaleInvoice, "kind" | "paymentId" | "returnId">) =>
  i.kind === t.kind &&
  i.paymentId === (t.kind === "PAYMENT" ? t.paymentId : null) &&
  i.returnId === (t.kind === "CREDIT" ? t.returnId : null);

export const saleInclude = {
  company: true,
  customer: { include: { addresses: { where: { kind: { not: "DELIVERY" } } } } },
  lines: {
    orderBy: { position: "asc" },
    include: { product: { include: { unit: true } } },
  },
  invoices: true,
  globals: { include: { invoice: true } },
  payments: { where: { cancelledAt: null }, orderBy: { createdAt: "asc" } },
  returns: {
    where: { cancelledAt: null },
    orderBy: { createdAt: "asc" },
    include: { lines: { include: { saleLine: true } } },
  },
} satisfies Prisma.SaleInclude;
type SaleData = Prisma.SaleGetPayload<{ include: typeof saleInclude }>;

/** Impuestos de una línea con su clave del SAT. */
async function taxReader(tx: Tx, companyId: string) {
  const taxes = await tx.tax.findMany({ where: { companyId } });
  return (line: { taxes: unknown }): LineTax[] =>
    (line.taxes as { name: string; amount: string; taxId?: string; rate?: string }[]).map((t) => {
      // Las ventas anteriores a la facturación solo guardaron el nombre del impuesto.
      const tax = taxes.find((x) => (t.taxId ? x.id === t.taxId : x.name === t.name));
      return {
        name: t.name,
        satTax: tax?.satTax ?? null,
        withholding: tax?.kind === "WITHHOLDING",
        rate: new Decimal(t.rate ?? tax?.rate ?? 0),
        amount: new Decimal(t.amount),
      };
    });
}

const customerOf = ({ customer }: SaleData): Customer => ({
  ...customer,
  name: customer.legalName ?? customer.name,
  fiscalZip: customer.addresses[0]?.zip ?? null,
});

const read = (invoice: { payload: string }) => JSON.parse(invoice.payload) as Cfdi;

/** La factura de la venta, si está vigente ante el SAT. */
export const mainInvoice = (sale: Pick<SaleData, "invoices">) =>
  sale.invoices.find((i) => i.kind === "SALE" && i.status === "STAMPED");
export const globalInvoice = (sale: Pick<SaleData, "globals">) =>
  sale.globals.find((g) => g.invoice.status === "STAMPED");

export type Draft = {
  cfdi: Cfdi;
  missing: string[];
  /** Importe del documento; el de un complemento es el del cobro. */
  total: Decimal;
};
type DraftInput = StampInput & { folio: string };

/** El comprobante con los datos actuales y todo lo que le falta. */
export async function draft(
  tx: Tx,
  companyId: string,
  target: Target,
  input: DraftInput,
): Promise<Draft> {
  const sale = await tx.sale.findFirstOrThrow({
    where: { id: target.saleId, companyId },
    include: saleInclude,
  });
  const replaced = sale.invoices.find((i) => i.id === target.replacesId);
  const shared = {
    folio: input.folio,
    issuedAt: local(new Date()),
    company: sale.company,
    paymentForm: input.paymentForm,
  };
  if (target.kind === "SALE") {
    if (sale.returns.reduce((left, r) => left.minus(r.total), sale.total).lessThanOrEqualTo(0))
      throw new UserError("La venta se devolvió completa: no hay nada que facturar.");
    const taxesOf = await taxReader(tx, companyId);
    return {
      total: sale.total,
      ...buildCfdi({
        ...shared,
        cfdiUse: input.cfdiUse,
        owed: sale.balance.greaterThan(0),
        total: sale.total,
        customer: customerOf(sale),
        related: replaced?.uuid ? [{ type: "04", uuid: replaced.uuid }] : [],
        lines: sale.lines.map((l) => ({
          name: l.name,
          sku: l.sku,
          satCode: l.product.satCode,
          unit: l.product.unit.name,
          unitSatCode: l.product.unit.satCode,
          symbol: l.symbol,
          quantity: l.quantity,
          unitPrice: l.unitPrice,
          subtotal: l.subtotal,
          taxes: taxesOf(l),
        })),
      }),
    };
  }
  return target.kind === "PAYMENT"
    ? draftPayment(sale, target.paymentId, replaced, shared)
    : draftCredit(sale, target.returnId, replaced, shared, await taxReader(tx, companyId));
}

type Shared = Omit<DraftInput, "cfdiUse"> & { issuedAt: string; company: SaleData["company"] };

/** Lo que cambió el saldo antes: el SAT pide que los comprobantes vayan en ese orden. */
function unstampedBefore(sale: SaleData, createdAt: Date) {
  const done = (key: "paymentId" | "returnId", id: string) =>
    sale.invoices.some((i) => i[key] === id && isStamped(i));
  return [
    ...sale.payments
      .filter((p) => p.amount.isPositive() && !done("paymentId", p.id))
      .map((p) => ({ ...p, what: "el complemento de" })),
    ...sale.returns
      .filter((r) => !done("returnId", r.id))
      .map((r) => ({ ...r, what: "la nota de crédito de" })),
  ]
    .filter((e) => e.createdAt < createdAt)
    .map((e) => `Timbrar antes ${e.what} ${e.folio}`);
}

/** Se relaciona con otra factura: deben coincidir el ambiente y los RFC. */
function checkRelated(invoice: SaleInvoice, cfdi: Cfdi) {
  const { Emisor, Receptor } = read(invoice);
  return [
    invoice.environment !== swEnvironment() && `El mismo ambiente de timbrado que ${invoice.folio}`,
    Emisor.Rfc !== cfdi.Emisor.Rfc && `Empresa: el mismo RFC con que se timbró ${invoice.folio}`,
    Receptor.Rfc !== cfdi.Receptor.Rfc &&
      `Cliente: el mismo RFC con que se timbró ${invoice.folio}`,
  ].filter((m) => m !== false);
}

function draftPayment(
  sale: SaleData,
  paymentId: string,
  replaced: SaleInvoice | undefined,
  shared: Shared,
): Draft {
  const payment = sale.payments.find((p) => p.id === paymentId);
  if (!payment?.amount.isPositive()) throw new UserError("El cobro no existe o está anulado.");
  const invoice = mainInvoice(sale);
  if (!invoice || read(invoice).MetodoPago !== "PPD")
    throw new UserError("El cobro no necesita complemento: su venta no tiene factura a crédito.");

  const stamped = sale.invoices.filter(isStamped);
  const paid = sale.payments.filter((p) => stamped.some((i) => i.paymentId === p.id));
  const credited = sale.returns.filter((r) => stamped.some((i) => i.returnId === r.id));
  const nodes = stamped.flatMap((i) => paymentOf(read(i))?.DoctoRelacionado[0] ?? []);
  // Una sustitución repite la parcialidad y el saldo de la que reemplaza.
  const old = replaced && paymentOf(read(replaced))?.DoctoRelacionado[0];
  const previousBalance = old
    ? new Decimal(old.ImpSaldoAnt)
    : [...paid.map((p) => p.amount), ...credited.map((r) => r.total)].reduce(
        (left, amount) => left.minus(amount),
        invoice.total,
      );
  const installment = old
    ? Number(old.NumParcialidad)
    : Math.max(0, ...nodes.map((n) => Number(n.NumParcialidad))) + 1;
  const day = dateText(payment.date);
  const recorded = local(payment.createdAt);
  const { cfdi, missing } = buildPaymentCfdi({
    ...shared,
    // La hora solo se conoce si se registró el mismo día; si no, el SAT pide las 12.
    paidAt: recorded.startsWith(day) ? recorded : `${day}T12:00:00`,
    reference: payment.reference,
    amount: payment.amount,
    customer: customerOf(sale),
    invoice: { uuid: invoice.uuid!, cfdi: read(invoice) },
    installment,
    previousBalance,
    replacedUuid: replaced?.uuid ?? undefined,
  });
  if (day > shared.issuedAt.slice(0, 10)) missing.push("Una fecha de cobro que no sea futura");
  const before = old ? [] : unstampedBefore(sale, payment.createdAt);
  if (!before.length && previousBalance.lessThan(payment.amount))
    missing.push(`Un cobro que no pase de lo que se debe de ${invoice.folio} ante el SAT`);
  return {
    cfdi,
    total: payment.amount,
    missing: [...checkRelated(invoice, cfdi), ...before, ...missing],
  };
}

/** Regímenes cuyos clientes pueden usar G02; los demás reciben la nota sin efectos fiscales. */
const DEDUCTIBLE = "601 603 606 612 620 621 622 623 624 625 626".split(" ");

function draftCredit(
  sale: SaleData,
  returnId: string,
  replaced: SaleInvoice | undefined,
  shared: Shared,
  taxesOf: (line: { taxes: unknown }) => LineTax[],
): Draft {
  const done = sale.returns.find((r) => r.id === returnId);
  if (!done) throw new UserError("La devolución no existe o está anulada.");
  const main = mainInvoice(sale);
  const inGlobal = main ? undefined : globalInvoice(sale);
  const invoice = main ?? inGlobal?.invoice;
  if (!invoice) throw new UserError("La venta no tiene una factura timbrada que acreditar.");
  if (inGlobal?.returnIds.includes(returnId))
    throw new UserError(`${done.folio} ya se descontó en la factura global ${invoice.folio}.`);
  const { cfdi, missing } = buildCfdi({
    ...shared,
    type: "E",
    owed: false,
    cfdiUse: DEDUCTIBLE.includes(sale.customer.taxRegime ?? "") ? "G02" : "S01",
    customer: inGlobal ? null : customerOf(sale),
    total: done.total,
    related: [
      { type: inGlobal ? "01" : "03", uuid: invoice.uuid! },
      ...(replaced?.uuid ? [{ type: "04" as const, uuid: replaced.uuid }] : []),
    ],
    // Una devolución de centavos puede redondearse a cero.
    lines: done.lines
      .filter((l) => !l.total.isZero())
      .map(({ saleLine, quantity, total }) => {
        const { subtotal, taxes } = splitTotal(total, taxesOf(saleLine));
        const { product } = sale.lines.find((l) => l.id === saleLine.id)!;
        const line = { subtotal, amount: subtotal, taxes, sku: saleLine.sku };
        return inGlobal
          ? {
              ...line,
              name: `Devolución de ${saleLine.name}`,
              satCode: "84111506",
              unit: "",
              unitSatCode: "ACT",
              symbol: "",
              quantity: new Decimal(1),
              unitPrice: subtotal,
            }
          : {
              ...line,
              name: saleLine.name,
              satCode: product.satCode,
              unit: product.unit.name,
              unitSatCode: product.unit.satCode,
              symbol: saleLine.symbol,
              quantity,
              unitPrice: subtotal.div(quantity).toDecimalPlaces(6),
            };
      }),
  });
  const before =
    replaced || read(invoice).MetodoPago !== "PPD" ? [] : unstampedBefore(sale, done.createdAt);
  return {
    cfdi,
    total: done.total,
    missing: [...checkRelated(invoice, cfdi), ...before, ...missing],
  };
}

/** Días de la factura global. Solo admite un mes: una semana termina con él. */
export function globalPeriod(periodicity: Periodicity, day: string) {
  const first = `${day.slice(0, 7)}-01`;
  const last = addDays(addMonths(first, 1), -1);
  if (periodicity === "04") return { from: first, to: last };
  const week = addDays(day, 6);
  return { from: day, to: periodicity === "01" ? day : week < last ? week : last };
}

const MAX_SALES = 1000;

/** Ventas cobradas, sin factura y de clientes sin RFC, menos lo que ya devolvieron. */
export async function globalSales(tx: Tx, companyId: string, period: { from: string; to: string }) {
  const live = { status: { in: ["PENDING", "STAMPED", "CANCELLING"] as SaleInvoiceStatus[] } };
  const sales = await tx.sale.findMany({
    where: {
      companyId,
      status: "CONFIRMED",
      date: { gte: new Date(period.from), lte: new Date(period.to) },
      balance: { lte: 0 },
      customer: { OR: [{ taxId: null }, { taxId: "XAXX010101000" }] },
      invoices: { none: { kind: "SALE", ...live } },
      globals: { none: { invoice: live } },
    },
    include: saleInclude,
    orderBy: [{ date: "asc" }, { folio: "asc" }],
    take: MAX_SALES + 1,
  });
  if (sales.length > MAX_SALES)
    throw new UserError(`Hay más de ${MAX_SALES} ventas. Elige un periodo más corto.`);
  return sales
    .map((sale) => ({
      sale,
      total: sale.returns.reduce((left, r) => left.minus(r.total), sale.total),
      returnIds: sale.returns.map((r) => r.id),
    }))
    .filter((s) => s.total.greaterThan(0));
}
export type GlobalSales = Awaited<ReturnType<typeof globalSales>>;

export const globalTotal = (sales: GlobalSales) =>
  sales.reduce((sum, s) => sum.plus(s.total), new Decimal(0));

export async function draftGlobal(
  tx: Tx,
  companyId: string,
  sales: GlobalSales,
  input: { folio: string; paymentForm: string; periodicity: Periodicity; from: string },
): Promise<Draft> {
  const company = await tx.company.findUniqueOrThrow({ where: { id: companyId } });
  const taxesOf = await taxReader(tx, companyId);
  const missing: string[] = [];
  const concepts = sales.map(({ sale }) => {
    const taxes: (LineTax & { base: Decimal })[] = [];
    let subtotal = new Decimal(0);
    for (const line of sale.lines) {
      const returned = sale.returns.flatMap((r) => r.lines).filter((l) => l.saleLineId === line.id);
      const left = returned.reduce((sum, l) => sum.minus(l.total), line.total);
      if (left.isZero()) continue;
      const net = returned.length
        ? splitTotal(left, taxesOf(line))
        : { subtotal: line.subtotal, taxes: taxesOf(line) };
      if (mixesIeps(net.taxes)) missing.push(mixedMessage(line.name));
      if (net.taxes.some((t) => t.withholding))
        missing.push(`Facturar aparte ${sale.folio}: la global no admite retenciones`);
      subtotal = subtotal.plus(net.subtotal);
      taxes.push(...net.taxes.map((t) => ({ ...t, base: net.subtotal })));
    }
    return { folio: sale.folio, subtotal, taxes };
  });
  // Una persona física en RESICO informa solo el total del periodo (regla 2.7.1.21).
  const single = company.taxRegime === "626" && company.taxId?.length === 13;
  const lines = single
    ? [
        {
          folio: input.folio,
          subtotal: concepts.reduce((sum, c) => sum.plus(c.subtotal), new Decimal(0)),
          taxes: concepts.flatMap((c) => c.taxes),
        },
      ]
    : concepts;
  const total = globalTotal(sales);
  const built = buildCfdi({
    folio: input.folio,
    issuedAt: local(new Date()),
    paymentForm: input.paymentForm,
    cfdiUse: "S01",
    owed: false,
    total,
    period: { periodicity: input.periodicity, day: input.from },
    company,
    customer: null,
    lines: lines.map(({ folio, subtotal, taxes }) => ({
      name: "Venta",
      sku: folio,
      satCode: "01010101",
      unit: "",
      unitSatCode: "ACT",
      symbol: "",
      quantity: new Decimal(1),
      unitPrice: subtotal,
      subtotal,
      taxes: mergeTaxes(taxes),
    })),
  });
  return { cfdi: built.cfdi, total, missing: [...new Set([...missing, ...built.missing])] };
}
