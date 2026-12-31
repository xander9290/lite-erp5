import "server-only";
import { sumLines } from "@/core/amounts";
import type { Ctx } from "@/core/context";
import { dateLabel, dateText, formatDateTime, today } from "@/core/dates";
import { db } from "@/core/db";
import type { Prisma } from "@/generated/prisma/client";
import { contains, inDates, pageArgs, sortBy, type ListParams } from "@/core/list";
import { decimalText, Decimal, formatMoney } from "@/core/money";
import { can } from "@/core/permissions";
import { availableStock } from "@/modules/inventory";
import { priceOptions } from "@/modules/price-lists";
import { PAYMENT_METHODS } from "@/core/payment-methods";
import { type SaleValues } from "./schemas";
import { customerBalance } from "./service";

const person = { include: { user: { select: { name: true } } } };

/** `open` deja solo lo que deben o está a favor, primero lo que vence antes. */
export async function listSales({ companyId }: Ctx, params: ListParams, open = false) {
  const { q, filters } = params;
  const pending = { status: "CONFIRMED" as const, balance: { gt: 0 } };
  const status = {
    borrador: { status: "DRAFT" as const },
    confirmada: { status: "CONFIRMED" as const },
    cancelada: { status: "CANCELLED" as const },
    "por-cobrar": pending,
    vencida: { ...pending, dueDate: { lt: new Date(today()) } },
    "a-favor": { status: "CONFIRMED" as const, balance: { lt: 0 } },
  }[filters.estado];
  const where = {
    companyId,
    ...(open && { status: "CONFIRMED" as const, balance: { not: 0 } }),
    ...status,
    date: inDates(params),
    ...(filters.cliente && { customerId: filters.cliente }),
    ...(filters.producto && {
      lines: { some: { productId: filters.producto } },
    }),
    ...(q && {
      OR: [
        { folio: contains(q) },
        { customerName: contains(q) },
        { customer: { name: contains(q) } },
        { salesperson: { user: { name: contains(q) } } },
        { attendedBy: { user: { name: contains(q) } } },
      ],
    }),
  };
  const [rows, total] = await Promise.all([
    db.sale.findMany({
      where,
      include: { salesperson: person, attendedBy: person },
      orderBy: sortBy<Prisma.SaleOrderByWithRelationInput>(
        params,
        {
          folio: (folio) => ({ folio }),
          fecha: (date) => ({ date }),
          vence: (sort) => ({ dueDate: { sort, nulls: "last" } }),
          cliente: (customerName) => ({ customerName }),
          vendedor: (name) => ({ salesperson: { user: { name } } }),
          atendio: (name) => ({ attendedBy: { user: { name } } }),
          total: (total) => ({ total }),
          saldo: (balance) => ({ balance }),
        },
        [open ? { dueDate: "asc" } : { date: "desc" }, { createdAt: "desc" }, { id: "asc" }],
      ),
      ...pageArgs(params),
    }),
    db.sale.count({ where }),
  ]);
  return {
    rows: rows.map((s) => ({
      id: s.id,
      folio: s.folio,
      date: dateLabel(s.date),
      dueDate: dateLabel(s.dueDate),
      customer: s.customerName,
      salesperson: s.salesperson.user.name,
      attendedBy: s.attendedBy.user.name,
      status: s.status,
      total: formatMoney(s.total),
      balance: s.status === "CONFIRMED" ? formatMoney(s.balance) : undefined,
      overdue: s.balance.greaterThan(0) && dateText(s.dueDate) < today(),
    })),
    total,
  };
}

/** Totales de lo que deben los clientes, lo vencido y lo que tienen a favor. */
export async function receivableSummary({ companyId }: Ctx) {
  const sum = async (where: Prisma.SaleWhereInput) =>
    (
      await db.sale.aggregate({
        where: { companyId, status: "CONFIRMED", ...where },
        _sum: { balance: true },
      })
    )._sum.balance ?? new Decimal(0);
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

/** Cuántas ventas tiene un cliente o un producto. */
export const countSales = (
  { companyId }: Ctx,
  of: { customerId: string } | { productId: string },
) =>
  db.sale.count({
    where: {
      companyId,
      ...("customerId" in of ? of : { lines: { some: { productId: of.productId } } }),
    },
  });

/** Precios, impuestos y existencias de los productos elegidos en una venta. */
export async function saleProducts(ctx: Ctx, ids: string[]) {
  const { companyId } = ctx;
  const products = await db.product.findMany({
    where: { companyId, id: { in: ids } },
    include: { unit: true, taxes: { include: { tax: true } } },
  });
  const [prices, stock] = await Promise.all([
    priceOptions(companyId, products),
    availableStock(ctx, ids),
  ]);
  return products.map((p) => ({
    id: p.id,
    symbol: p.unit.symbol,
    decimals: p.unit.allowsDecimals,
    movesStock: p.type === "GOOD",
    tracked: p.tracking !== "NONE",
    prices: prices.get(p.id)!,
    taxes: p.taxes.map(({ tax }) => ({
      name: tax.name,
      rate: tax.rate.toFixed(),
      kind: tax.kind,
    })),
    stock: stock.filter((s) => s.productId === p.id),
  }));
}

export type SaleProduct = Awaited<ReturnType<typeof saleProducts>>[number];

/** Lo que el vendedor necesita saber del cliente elegido. */
export async function saleCustomer({ companyId }: Ctx, id: string) {
  const c = await db.contact.findFirst({
    where: { id, companyId, isCustomer: true },
    include: { priceList: true, paymentTerm: true, salesperson: true },
  });
  if (!c) return null;
  return {
    priceListId: c.priceListId,
    priceListName: c.priceList?.name,
    salespersonId: c.salesperson?.active ? c.salesperson.id : null,
    credit: c.creditLimit.greaterThan(0)
      ? [formatMoney(c.creditLimit), c.paymentTerm?.name].filter(Boolean).join(", ")
      : null,
    owed: formatMoney(await customerBalance(companyId, id)),
  };
}

export type SaleCustomer = NonNullable<Awaited<ReturnType<typeof saleCustomer>>>;

/** Venta con la forma que espera el formulario. */
export async function getSaleValues({ companyId }: Ctx, id: string): Promise<SaleValues | null> {
  const s = await db.sale.findFirst({
    where: { id, companyId },
    include: { lines: { orderBy: { position: "asc" } }, customer: true },
  });
  return (
    s && {
      customerId: s.customerId,
      customerLabel: s.customer.name,
      warehouseId: s.warehouseId,
      salespersonId: s.salespersonId,
      attendedById: s.attendedById,
      date: dateText(s.date),
      notes: s.notes,
      lines: s.lines.map((l) => ({
        productId: l.productId,
        productLabel: `${l.name} · ${l.sku}`,
        quantity: l.quantity.toFixed(),
        source: l.source === "MANUAL" ? "manual" : (l.priceListId ?? "base"),
        unitPrice: l.source === "MANUAL" ? decimalText(l.unitPrice) : "",
        discount: l.discount.isZero() ? "" : l.discount.toFixed(),
        lotCode: l.lotCode ?? "",
      })),
    }
  );
}

/** Venta para consultar o imprimir, con los importes guardados. */
export async function getSale(ctx: Ctx, id: string) {
  const { companyId } = ctx;
  const s = await db.sale.findFirst({
    where: { id, companyId },
    include: {
      company: true,
      warehouse: true,
      salesperson: person,
      attendedBy: person,
      lines: {
        orderBy: { position: "asc" },
        include: {
          product: { include: { unit: true } },
          returns: { where: { return: { cancelledAt: null } } },
        },
      },
      payments: { orderBy: { createdAt: "asc" } },
      returns: { orderBy: { createdAt: "asc" } },
    },
  });
  if (!s) return null;
  const zero = new Decimal(0);
  const { taxes } = sumLines(
    s.lines.map((l) => ({
      ...l,
      taxes: l.taxes as { name: string; amount: string }[],
    })),
  );
  // El margen no cuenta lo devuelto.
  let sold = zero;
  let cost = zero;
  for (const l of s.lines) {
    const left = l.returns.reduce((sum, r) => sum.minus(r.quantity), l.quantity);
    sold = sold.plus(l.subtotal.times(left).div(l.quantity));
    cost = cost.plus(l.unitCost.times(left));
  }
  const margin = sold.minus(cost);
  return {
    id: s.id,
    folio: s.folio,
    status: s.status,
    company: { name: s.company.name, taxId: s.company.taxId },
    customerId: s.customerId,
    customer: s.customerName,
    customerTaxId: s.customerTaxId,
    salesperson: s.salesperson.user.name,
    attendedBy: s.attendedBy.user.name,
    warehouseId: s.warehouseId,
    warehouse: s.warehouse.name,
    date: dateLabel(s.date),
    dueDate: dateLabel(s.dueDate),
    overdue: s.balance.greaterThan(0) && dateText(s.dueDate) < today(),
    notes: s.notes,
    lines: s.lines.map((l) => {
      const returned = l.returns.reduce((sum, r) => sum.plus(r.quantity), zero);
      return {
        id: l.id,
        name: l.name,
        sku: l.sku,
        lotCode: l.lotCode,
        quantity: `${l.quantity.toFixed()} ${l.symbol}`,
        source: l.sourceName,
        unitPrice: formatMoney(l.unitPrice),
        discount: l.discount.isZero() ? "" : `${l.discount.toFixed()} %`,
        subtotal: formatMoney(l.subtotal),
        returned: returned.isZero() ? "" : returned.toFixed(),
        /** Lo que aún se puede devolver. */
        left: l.quantity.minus(returned).toFixed(),
        decimals: l.product.unit.allowsDecimals,
      };
    }),
    subtotal: formatMoney(s.subtotal),
    taxes: taxes.map(({ name, amount }) => ({
      name,
      amount: formatMoney(amount),
    })),
    total: formatMoney(s.total),
    /** Positivo se debe, negativo es saldo a favor. */
    balanceSign: s.balance.isZero() ? 0 : s.balance.isPositive() ? 1 : -1,
    balance: formatMoney(s.balance.abs()),
    balanceText: decimalText(s.balance.abs()),
    margin:
      s.status === "CONFIRMED" && can(ctx.permissions, "sale.margin")
        ? {
            cost: formatMoney(cost.toDecimalPlaces(2)),
            amount: formatMoney(margin.toDecimalPlaces(2)),
            percent: sold.isZero() ? "" : `${margin.div(sold).times(100).toFixed(1)} %`,
          }
        : null,
    payments: s.payments.map((p) => ({
      id: p.id,
      folio: p.folio,
      date: dateLabel(p.date),
      type: p.amount.isNegative() ? "Reembolso" : "Cobro",
      method: PAYMENT_METHODS[p.method],
      reference: p.reference,
      amount: formatMoney(p.amount),
      cancelled: !!p.cancelledAt,
    })),
    returns: s.returns.map((r) => ({
      id: r.id,
      folio: r.folio,
      date: formatDateTime(r.createdAt),
      reason: r.reason,
      total: formatMoney(r.total),
      cancelled: !!r.cancelledAt,
    })),
  };
}

export type SaleDetail = NonNullable<Awaited<ReturnType<typeof getSale>>>;
