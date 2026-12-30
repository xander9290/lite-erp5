import "server-only";
import { sumLines } from "@/core/amounts";
import type { Ctx } from "@/core/context";
import { dateText, formatDateTime, today } from "@/core/dates";
import { db } from "@/core/db";
import { contains, pageArgs, type ListParams } from "@/core/list";
import { decimalText, Decimal, formatMoney } from "@/core/money";
import { can } from "@/core/permissions";
import { availableStock } from "@/modules/inventory";
import { priceOptions } from "@/modules/price-lists";
import { PAYMENT_METHODS, type SaleValues } from "./schemas";
import { customerBalance } from "./service";

const person = { include: { user: { select: { name: true } } } };

export async function listSales({ companyId }: Ctx, params: ListParams) {
  const { q, filters } = params;
  const pending = { status: "CONFIRMED" as const, balance: { gt: 0 } };
  const status = {
    borrador: { status: "DRAFT" as const },
    confirmada: { status: "CONFIRMED" as const },
    cancelada: { status: "CANCELLED" as const },
    "por-cobrar": pending,
    vencida: { ...pending, dueDate: { lt: new Date(today()) } },
  }[filters.estado];
  const where = {
    companyId,
    ...status,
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
      orderBy: [{ date: "desc" }, { createdAt: "desc" }, { id: "asc" }],
      ...pageArgs(params),
    }),
    db.sale.count({ where }),
  ]);
  return {
    rows: rows.map((s) => ({
      id: s.id,
      folio: s.folio,
      date: dateText(s.date),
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
    include: { priceList: true, salesperson: true },
  });
  if (!c) return null;
  return {
    priceListId: c.priceListId,
    priceListName: c.priceList?.name,
    salespersonId: c.salesperson?.active ? c.salesperson.id : null,
    credit: c.creditLimit.greaterThan(0)
      ? `${formatMoney(c.creditLimit)} a ${c.creditDays} días`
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
        include: { returns: { where: { return: { cancelledAt: null } } } },
      },
      payments: { orderBy: { createdAt: "asc" } },
      returns: { orderBy: { createdAt: "asc" } },
    },
  });
  if (!s) return null;
  const zero = new Decimal(0);
  const { taxes } = sumLines(
    s.lines.map((l) => ({ ...l, taxes: l.taxes as { name: string; amount: string }[] })),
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
    date: dateText(s.date),
    dueDate: dateText(s.dueDate),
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
      };
    }),
    subtotal: formatMoney(s.subtotal),
    taxes: taxes.map(({ name, amount }) => ({ name, amount: formatMoney(amount) })),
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
            percent: sold.isZero()
              ? ""
              : `${margin.div(sold).times(100).toFixed(1)} %`,
          }
        : null,
    payments: s.payments.map((p) => ({
      id: p.id,
      folio: p.folio,
      date: dateText(p.date),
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
