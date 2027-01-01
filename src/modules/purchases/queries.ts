import "server-only";
import { sumLines } from "@/core/amounts";
import { listedBranch, openedBranch } from "@/core/branch";
import type { Ctx } from "@/core/context";
import { dateLabel, dateText, formatDateTime, today } from "@/core/dates";
import { db } from "@/core/db";
import type { Prisma } from "@/generated/prisma/client";
import { contains, inDates, pageArgs, sortBy, type ListParams } from "@/core/list";
import { Decimal, decimalText, formatMoney } from "@/core/money";
import { belowMinimum } from "@/modules/inventory";
import { proposedCost, type PurchasedProduct } from "./pricing";
import type { PurchaseValues } from "./schemas";
import { receivedByLine, seesCosts } from "./service";

const zero = new Decimal(0);
const person = { include: { user: { select: { name: true } } } };

export async function listPurchases(ctx: Ctx, params: ListParams) {
  const { q, filters } = params;
  const status = {
    borrador: { status: "DRAFT" as const },
    confirmada: { status: "CONFIRMED" as const },
    cancelada: { status: "CANCELLED" as const },
    "por-recibir": { pending: true },
    atrasada: { pending: true, expectedDate: { lt: new Date(today()) } },
  }[filters.estado];
  const where = {
    companyId: ctx.companyId,
    ...status,
    date: inDates(params),
    ...(filters.proveedor && { supplierId: filters.proveedor }),
    warehouse: listedBranch(ctx, filters.sucursal),
    ...(filters.producto && {
      lines: { some: { productId: filters.producto } },
    }),
    ...(q && {
      OR: [
        { folio: contains(q) },
        { supplierName: contains(q) },
        { supplier: { name: contains(q) } },
        { buyer: { user: { name: contains(q) } } },
        { receipts: { some: { reference: contains(q) } } },
      ],
    }),
  };
  const [rows, total] = await Promise.all([
    db.purchase.findMany({
      where,
      include: {
        buyer: person,
        _count: { select: { receipts: { where: { cancelledAt: null } } } },
      },
      orderBy: sortBy<Prisma.PurchaseOrderByWithRelationInput>(
        params,
        {
          folio: (folio) => ({ folio }),
          fecha: (date) => ({ date }),
          proveedor: (supplierName) => ({ supplierName }),
          comprador: (name) => ({ buyer: { user: { name } } }),
          espera: (sort) => ({ expectedDate: { sort, nulls: "last" } }),
          // Ordenar por total también revelaría los costos.
          ...(seesCosts(ctx) && { total: (total) => ({ total }) }),
        },
        [{ date: "desc" }, { createdAt: "desc" }, { id: "asc" }],
      ),
      ...pageArgs(params),
    }),
    db.purchase.count({ where }),
  ]);
  return {
    rows: rows.map((p) => ({
      id: p.id,
      folio: p.folio,
      date: dateLabel(p.date),
      expectedDate: dateLabel(p.expectedDate),
      late: p.pending && !!p.expectedDate && dateText(p.expectedDate) < today(),
      supplier: p.supplierName,
      buyer: p.buyer.user.name,
      status: p.status,
      reception:
        p.status !== "CONFIRMED"
          ? ""
          : p.pending
            ? p._count.receipts
              ? "Parcial"
              : "Por recibir"
            : p.closedAt
              ? "Cerrada"
              : "Completa",
      total: seesCosts(ctx) ? formatMoney(p.total) : undefined,
    })),
    total,
  };
}

/** Cuántas compras tiene un proveedor o un producto en la sucursal activa, como su lista. */
export const countPurchases = (ctx: Ctx, of: { supplierId: string } | { productId: string }) =>
  db.purchase.count({
    where: {
      companyId: ctx.companyId,
      warehouse: listedBranch(ctx),
      ...("supplierId" in of ? of : { lines: { some: { productId: of.productId } } }),
    },
  });

/** Unidades, impuestos y último costo de los productos elegidos en una compra. */
export async function purchaseProducts(
  { companyId }: Ctx,
  ids: string[],
  supplierId: string,
): Promise<PurchasedProduct[]> {
  const [products, received, ordered] = await Promise.all([
    db.product.findMany({
      where: { companyId, id: { in: ids } },
      include: {
        unit: true,
        units: { orderBy: { factor: "asc" } },
        taxes: { include: { tax: true } },
      },
    }),
    // Lo que de verdad cobró el proveedor cuenta más que lo que se pidió.
    db.receiptLine.findMany({
      where: {
        companyId,
        purchaseLine: { productId: { in: ids } },
        receipt: { cancelledAt: null, purchase: { supplierId } },
      },
      include: { purchaseLine: true },
      orderBy: [{ receipt: { createdAt: "desc" } }, { position: "asc" }],
      distinct: ["purchaseLineId"],
    }),
    db.purchaseLine.findMany({
      where: {
        companyId,
        productId: { in: ids },
        purchase: { supplierId, status: "CONFIRMED" },
      },
      orderBy: [{ purchase: { confirmedAt: "desc" } }, { position: "asc" }],
      distinct: ["productId"],
    }),
  ]);
  return products.map((p) => {
    const order = ordered.find((l) => l.productId === p.id);
    const last =
      received.find((l) => l.purchaseLine.productId === p.id)?.unitCost ??
      order?.unitCost.times(new Decimal(100).minus(order.discount)).div(100).div(order.factor) ??
      p.cost;
    return {
      id: p.id,
      symbol: p.unit.symbol,
      decimals: p.unit.allowsDecimals,
      unitName: p.unit.name,
      units: p.units.map((u) => ({ name: u.name, factor: u.factor.toFixed() })),
      taxes: p.taxes.map(({ tax }) => ({
        name: tax.name,
        rate: tax.rate.toFixed(),
        kind: tax.kind,
      })),
      lastCost: last.isZero() ? null : last.toFixed(),
    };
  });
}

/** Líneas con lo que falta en un almacén para llegar a sus mínimos, menos lo ya pedido. */
export async function suggestedLines(ctx: Ctx, warehouseId: string) {
  const { companyId } = ctx;
  const [missing, orders] = await Promise.all([
    belowMinimum(ctx, warehouseId),
    db.purchase.findMany({
      where: { companyId, warehouseId, pending: true },
      include: { lines: true },
    }),
  ]);
  const received = await receivedByLine(
    db,
    companyId,
    orders.map((o) => o.id),
  );
  const onOrder = (productId: string) =>
    orders
      .flatMap((o) => o.lines)
      .filter((l) => l.productId === productId)
      .reduce(
        (sum, l) => sum.plus(l.quantity.times(l.factor)).minus(received.get(l.id) ?? 0),
        zero,
      );
  const needed = missing
    .map((m) => ({ ...m, missing: m.missing.minus(onOrder(m.productId)) }))
    .filter((m) => m.missing.greaterThan(0))
    .slice(0, 500);
  const ids = needed.map((m) => m.productId);
  const [products, names] = await Promise.all([
    purchaseProducts(ctx, ids, ""),
    db.product.findMany({ where: { companyId, id: { in: ids } } }),
  ]);
  const lines: PurchaseValues["lines"] = needed.map((m) => {
    const { name, sku } = names.find((p) => p.id === m.productId)!;
    return {
      productId: m.productId,
      productLabel: `${name} · ${sku}`,
      unitName: "",
      quantity: m.missing.toFixed(),
      unitCost: proposedCost(
        products.find((p) => p.id === m.productId),
        "",
      ),
      discount: "",
    };
  });
  return { lines, products };
}

/** Compra con la forma que espera el formulario. */
export async function getPurchaseValues(
  { companyId }: Ctx,
  id: string,
): Promise<PurchaseValues | null> {
  const p = await db.purchase.findFirst({
    where: { id, companyId },
    include: {
      supplier: true,
      lines: {
        orderBy: { position: "asc" },
        include: { product: { include: { unit: true } } },
      },
    },
  });
  return (
    p && {
      supplierId: p.supplierId,
      supplierLabel: p.supplier.name,
      buyerId: p.buyerId,
      warehouseId: p.warehouseId,
      date: dateText(p.date),
      expectedDate: dateText(p.expectedDate),
      notes: p.notes,
      lines: p.lines.map((l) => ({
        productId: l.productId,
        productLabel: `${l.name} · ${l.sku}`,
        unitName: l.unitName === l.product.unit.name ? "" : l.unitName,
        quantity: l.quantity.toFixed(),
        unitCost: decimalText(l.unitCost),
        discount: l.discount.isZero() ? "" : l.discount.toFixed(),
      })),
    }
  );
}

/** Compra para consultar, recibir o imprimir. Sin permiso de costos, los importes van vacíos. */
export async function getPurchase(ctx: Ctx, id: string) {
  const p = await db.purchase.findFirst({
    where: {
      id,
      companyId: ctx.companyId,
      warehouse: openedBranch(ctx, "supplierInvoice.read"),
    },
    include: {
      company: true,
      warehouse: true,
      buyer: person,
      lines: {
        orderBy: { position: "asc" },
        include: { product: { include: { unit: true } } },
      },
      receipts: {
        orderBy: { createdAt: "asc" },
        include: {
          warehouse: true,
          receivedBy: person,
          lines: {
            orderBy: { position: "asc" },
            include: { returns: { where: { return: { cancelledAt: null } } } },
          },
        },
      },
      returns: { orderBy: { createdAt: "asc" }, include: { warehouse: true } },
    },
  });
  if (!p) return null;
  const costs = seesCosts(ctx);
  const money = (n: Decimal) => (costs ? formatMoney(n) : "");
  const active = p.receipts
    .filter((r) => !r.cancelledAt)
    .flatMap((r) => r.lines.map((l) => ({ ...l, folio: r.folio })));
  const { taxes } = sumLines(
    p.lines.map((l) => ({
      ...l,
      taxes: l.taxes as { name: string; amount: string }[],
    })),
  );
  const left = (l: (typeof active)[number]) =>
    l.returns.reduce((sum, r) => sum.minus(r.quantity), l.quantity);
  const lines = p.lines.map((l) => {
    const ordered = l.quantity.times(l.factor);
    const received = active
      .filter((r) => r.purchaseLineId === l.id)
      .reduce((sum, r) => sum.plus(r.quantity), zero);
    const net = l.unitCost.times(new Decimal(100).minus(l.discount)).div(100);
    return {
      id: l.id,
      productId: l.productId,
      name: l.name,
      sku: l.sku,
      symbol: l.symbol,
      unitName: l.unitName,
      tracking: l.product.tracking,
      quantity: `${l.quantity.toFixed()} ${l.unitName}`,
      /** Solo si se compra en otra unidad. */
      equals: l.factor.equals(1) ? "" : `${ordered.toFixed()} ${l.symbol}`,
      received: `${received.toFixed()} ${l.symbol}`,
      left: ordered.minus(received).toFixed(),
      decimals: l.product.unit.allowsDecimals,
      unitCost: money(l.unitCost),
      netCost: costs ? decimalText(net.toDecimalPlaces(4)) : "",
      discount: costs && !l.discount.isZero() ? `${l.discount.toFixed()} %` : "",
      subtotal: money(l.subtotal),
    };
  });
  return {
    id: p.id,
    folio: p.folio,
    status: p.status,
    pending: p.pending,
    closed: !!p.closedAt,
    showCosts: costs,
    company: { name: p.company.name, taxId: p.company.taxId },
    supplierId: p.supplierId,
    supplier: p.supplierName,
    supplierTaxId: p.supplierTaxId,
    buyer: p.buyer.user.name,
    warehouseId: p.warehouseId,
    warehouse: p.warehouse.name,
    branchId: p.warehouse.branchId,
    date: dateLabel(p.date),
    expectedDate: dateLabel(p.expectedDate),
    late: p.pending && !!p.expectedDate && dateText(p.expectedDate) < today(),
    notes: p.notes,
    lines,
    totals: costs
      ? [
          { name: "Subtotal", amount: formatMoney(p.subtotal) },
          ...taxes.map((t) => ({
            name: t.name,
            amount: formatMoney(t.amount),
          })),
          { name: "Total", amount: formatMoney(p.total) },
        ]
      : [],
    /** Valor de lo recibido menos lo devuelto, sin impuestos y al costo real. */
    receivedValue: costs
      ? formatMoney(
          active.reduce((sum, l) => sum.plus(left(l).times(l.unitCost)), zero).toDecimalPlaces(2),
        )
      : "",
    receipts: p.receipts.map((r) => ({
      id: r.id,
      folio: r.folio,
      date: formatDateTime(r.createdAt),
      receivedBy: r.receivedBy.user.name,
      warehouse: r.warehouse.name,
      reference: r.reference,
      stockDocumentId: r.stockDocumentId,
      cancelled: !!r.cancelledAt,
    })),
    returns: p.returns.map((r) => ({
      id: r.id,
      folio: r.folio,
      date: formatDateTime(r.createdAt),
      warehouse: r.warehouse.name,
      reason: r.reason,
      stockDocumentId: r.stockDocumentId,
      cancelled: !!r.cancelledAt,
    })),
    /** Lo recibido que aún se puede devolver. */
    returnable: active
      .filter((l) => left(l).greaterThan(0))
      .map((l) => {
        const line = p.lines.find((x) => x.id === l.purchaseLineId)!;
        return {
          id: l.id,
          label: [line.name, l.lotCode, l.folio].filter(Boolean).join(" · "),
          left: `${left(l).toFixed()} ${line.symbol}`,
          decimals: line.product.unit.allowsDecimals,
        };
      }),
  };
}

export type PurchaseDetail = NonNullable<Awaited<ReturnType<typeof getPurchase>>>;
