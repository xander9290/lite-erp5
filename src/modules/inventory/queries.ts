import "server-only";
import { Prisma } from "@/generated/prisma/client";
import type { Ctx } from "@/core/context";
import { dateText, formatDateTime } from "@/core/dates";
import { db } from "@/core/db";
import { contains, inDays, PAGE_SIZE, pageArgs, sortBy, type ListParams } from "@/core/list";
import { decimalText, formatMoney, type Decimal } from "@/core/money";
import { can } from "@/core/permissions";
import { toPick, toPickRows } from "./to-pick";
import { DOCUMENT_TYPES, typeInfo, type DocumentValues, type WarehouseValues } from "./schemas";

const canCost = (ctx: Ctx) => can(ctx.permissions, "stock.cost");

export async function listWarehouses({ companyId }: Ctx, params: ListParams) {
  const where = {
    companyId,
    active: params.filters.estado !== "archivados",
    name: contains(params.q),
  };
  const [rows, total] = await Promise.all([
    db.warehouse.findMany({
      where,
      include: { branch: true },
      orderBy: { name: "asc" },
      ...pageArgs(params),
    }),
    db.warehouse.count({ where }),
  ]);
  return { rows, total };
}

export const getWarehouse = ({ companyId }: Ctx, id: string): Promise<WarehouseValues | null> =>
  db.warehouse.findFirst({
    where: { id, companyId },
    select: { name: true, branchId: true, allowNegative: true, active: true },
  });

/** Almacenes activos para elegir, más los que `current` ya usa; de toda la empresa o de `branchId`. */
export async function warehouseOptions(
  { companyId }: Ctx,
  { branchId, current = [] }: { branchId?: string; current?: string[] } = {},
) {
  const rows = await db.warehouse.findMany({
    where: { companyId, branchId, OR: [{ active: true }, { id: { in: current } }] },
    include: { branch: true },
    orderBy: { name: "asc" },
  });
  const several = rows.some((w) => w.branchId !== rows[0].branchId);
  return rows.map((w) => ({
    value: w.id,
    label: several ? `${w.name} · ${w.branch.name}` : w.name,
  }));
}

/** ¿Algún producto lleva lotes o series? Si no, no se muestran esas columnas. */
export const usesLots = async ({ companyId }: Ctx) =>
  !!(await db.product.findFirst({ where: { companyId, tracking: { not: "NONE" } } }));

export const searchGoods = async ({ companyId }: Ctx, q: string) =>
  (
    await db.product.findMany({
      where: {
        companyId,
        active: true,
        type: "GOOD",
        OR: [{ name: contains(q) }, { sku: contains(q) }, { barcode: contains(q) }],
      },
      orderBy: [{ name: "asc" }, { id: "asc" }],
      take: 20,
    })
  ).map((p) => ({ value: p.id, label: `${p.name} · ${p.sku}` }));

/** Existencias por producto, almacén y lote; primero los lotes que caducan antes. */
export async function availableStock({ companyId }: Ctx, productIds: string[]) {
  const sums = await db.stockMove.groupBy({
    by: ["productId", "warehouseId", "lotId"],
    where: { companyId, productId: { in: productIds } },
    _sum: { quantity: true },
  });
  const lots = await db.lot.findMany({ where: { companyId, productId: { in: productIds } } });
  return sums
    .filter((s) => !s._sum.quantity?.isZero())
    .map((s) => {
      const lot = lots.find((l) => l.id === s.lotId);
      return {
        productId: s.productId,
        warehouseId: s.warehouseId,
        quantity: s._sum.quantity!.toFixed(),
        lotCode: lot?.code ?? "",
        expiresAt: dateText(lot?.expiresAt ?? null),
      };
    })
    .sort(
      (a, b) =>
        (a.expiresAt || "9").localeCompare(b.expiresAt || "9") ||
        a.lotCode.localeCompare(b.lotCode),
    );
}

/** Lo que falta para llegar al mínimo de cada producto en un almacén. */
export async function belowMinimum({ companyId }: Ctx, warehouseId: string) {
  const [minimums, sums] = await Promise.all([
    db.stockMinimum.findMany({
      where: { companyId, warehouseId, product: { active: true, isPurchased: true } },
      orderBy: { product: { name: "asc" } },
    }),
    db.stockMove.groupBy({
      by: ["productId"],
      where: { companyId, warehouseId },
      _sum: { quantity: true },
    }),
  ]);
  return minimums
    .map(({ productId, minimum }) => ({
      productId,
      missing: minimum.minus(sums.find((s) => s.productId === productId)?._sum.quantity ?? 0),
    }))
    .filter((m) => m.missing.greaterThan(0));
}

/** Una fila por producto y almacén. */
export async function listStock(ctx: Ctx, params: ListParams) {
  const { q, page, filters } = params;
  const like = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
  const conditions = [
    Prisma.sql`p."companyId" = ${ctx.companyId} AND p."type" = 'GOOD'`,
    // Lo archivado solo aparece si aún tiene existencias.
    Prisma.sql`((p."active" AND w."active") OR COALESCE(s.quantity, 0) <> 0 OR t.quantity > 0)`,
  ];
  if (q)
    conditions.push(
      Prisma.sql`(p."name" ILIKE ${like} OR p."sku" ILIKE ${like} OR p."barcode" ILIKE ${like})`,
    );
  if (filters.almacen) conditions.push(Prisma.sql`w."id" = ${filters.almacen}`);
  if (filters.estado === "con") conditions.push(Prisma.sql`s.quantity > 0`);
  if (filters.estado === "bajo") conditions.push(Prisma.sql`COALESCE(s.quantity, 0) < m."minimum"`);
  if (filters.estado === "surtir") conditions.push(Prisma.sql`t.quantity > 0`);
  if (filters.estado === "negativas") conditions.push(Prisma.sql`s.quantity < 0`);
  const from = Prisma.sql`
    FROM "Product" p
    JOIN "Unit" u ON u."id" = p."unitId"
    JOIN "Warehouse" w ON w."companyId" = p."companyId"
    LEFT JOIN (
      SELECT "productId", "warehouseId", SUM("quantity") AS quantity
      FROM "StockMove" WHERE "companyId" = ${ctx.companyId} GROUP BY 1, 2
    ) s ON s."productId" = p."id" AND s."warehouseId" = w."id"
    LEFT JOIN (${toPick(ctx.companyId)}) t
      ON t."productId" = p."id" AND t."warehouseId" = w."id"
    LEFT JOIN "StockMinimum" m ON m."productId" = p."id" AND m."warehouseId" = w."id"
    WHERE ${Prisma.join(conditions, " AND ")}`;
  type Row = {
    productId: string;
    warehouseId: string;
    name: string;
    sku: string;
    symbol: string;
    warehouse: string;
    cost: Decimal;
    quantity: Decimal;
    toPick: Decimal;
    minimum: Decimal | null;
  };
  const column = (sql: string) => (dir: string) =>
    Prisma.raw(`${sql} ${dir === "asc" ? "ASC" : "DESC NULLS LAST"}`);
  const order = sortBy(
    params,
    {
      producto: column('p."name"'),
      sku: column('p."sku"'),
      almacen: column('w."name"'),
      existencia: column("COALESCE(s.quantity, 0)"),
      surtir: column("COALESCE(t.quantity, 0)"),
      minimo: column('m."minimum"'),
      ...(canCost(ctx) && {
        costo: column('p."cost"'),
        valor: column('p."cost" * COALESCE(s.quantity, 0)'),
      }),
    },
    [Prisma.raw('p."name", p."id", w."name"')],
  );
  const [rows, [{ total }]] = await Promise.all([
    db.$queryRaw<Row[]>`
      SELECT p."id" AS "productId", w."id" AS "warehouseId", p."name", p."sku", u."symbol",
        w."name" AS warehouse, p."cost", COALESCE(s.quantity, 0) AS quantity,
        COALESCE(t.quantity, 0) AS "toPick", m."minimum"
      ${from}
      ORDER BY ${Prisma.join(order)}
      LIMIT ${PAGE_SIZE} OFFSET ${(page - 1) * PAGE_SIZE}`,
    db.$queryRaw<{ total: number }[]>`SELECT COUNT(*)::int AS total ${from}`,
  ]);
  return {
    rows: rows.map((r) => ({
      id: `${r.productId}/${r.warehouseId}`,
      productId: r.productId,
      name: r.name,
      sku: r.sku,
      warehouse: r.warehouse,
      quantity: `${r.quantity.toFixed()} ${r.symbol}`,
      toPick: r.toPick.isZero() ? "" : `${r.toPick.toFixed()} ${r.symbol}`,
      minimum: r.minimum?.toFixed(),
      alert: r.quantity.isNegative() || !!r.minimum?.greaterThan(r.quantity),
      cost: canCost(ctx) ? formatMoney(r.cost.toDecimalPlaces(4)) : undefined,
      value: canCost(ctx) ? formatMoney(r.cost.times(r.quantity).toDecimalPlaces(2)) : undefined,
    })),
    total,
  };
}

/** Existencias, mínimos y lotes de un producto. */
export async function getProductStock(ctx: Ctx, productId: string) {
  const { companyId } = ctx;
  const product = await db.product.findFirst({
    where: { id: productId, companyId, type: "GOOD" },
    include: { unit: true, stockMinimums: true },
  });
  if (!product) return null;
  const [warehouses, sums, lots, pending] = await Promise.all([
    db.warehouse.findMany({ where: { companyId }, orderBy: { name: "asc" } }),
    db.stockMove.groupBy({
      by: ["warehouseId", "lotId"],
      where: { companyId, productId },
      _sum: { quantity: true },
    }),
    db.lot.findMany({ where: { companyId, productId } }),
    toPickRows(db, companyId, [productId]),
  ]);
  const quantity = (n: Decimal) => `${n.toFixed()} ${product.unit.symbol}`;
  const zero = product.cost.times(0);
  const totalOf = (rows: typeof sums) =>
    rows.reduce((sum, s) => sum.plus(s._sum.quantity ?? 0), zero);
  const total = totalOf(sums);
  return {
    name: product.name,
    tracked: product.tracking !== "NONE",
    total: quantity(total),
    cost: canCost(ctx) ? formatMoney(product.cost.toDecimalPlaces(4)) : undefined,
    value: canCost(ctx) ? formatMoney(product.cost.times(total).toDecimalPlaces(2)) : undefined,
    warehouses: warehouses
      .map((w) => ({
        id: w.id,
        name: w.name,
        active: w.active,
        amount: totalOf(sums.filter((s) => s.warehouseId === w.id)),
        minimum: product.stockMinimums.find((m) => m.warehouseId === w.id)?.minimum.toFixed() ?? "",
      }))
      .filter((w) => w.active || !w.amount.isZero())
      .map(({ amount, ...w }) => {
        const toPick = pending.find((t) => t.warehouseId === w.id);
        return {
          ...w,
          quantity: quantity(amount),
          toPick: toPick && quantity(toPick.quantity),
        };
      }),
    lots: sums
      .filter((s) => s.lotId && !s._sum.quantity?.isZero())
      .map((s) => {
        const lot = lots.find((l) => l.id === s.lotId)!;
        return {
          id: `${lot.id}/${s.warehouseId}`,
          code: lot.code,
          expiresAt: dateText(lot.expiresAt),
          warehouse: warehouses.find((w) => w.id === s.warehouseId)!.name,
          quantity: quantity(s._sum.quantity ?? zero),
        };
      })
      // Primero lo que caduca antes.
      .sort((a, b) => (a.expiresAt || "9").localeCompare(b.expiresAt || "9")),
  };
}

const moveRow = (
  ctx: Ctx,
  m: Prisma.StockMoveGetPayload<{ include: { warehouse: true; lot: true } }>,
) => ({
  id: String(m.id),
  date: formatDateTime(m.createdAt),
  warehouse: m.warehouse.name,
  lot: m.lot?.code,
  quantity: m.quantity.isPositive() ? `+${m.quantity.toFixed()}` : m.quantity.toFixed(),
  cost: canCost(ctx) ? formatMoney(m.unitCost.toDecimalPlaces(4)) : undefined,
});

/** Historial de movimientos de un producto, del más reciente al más antiguo. */
export async function listMoves(ctx: Ctx, productId: string, params: ListParams) {
  const where = {
    companyId: ctx.companyId,
    productId,
    createdAt: inDays(params),
    document: { folio: contains(params.q) },
    ...(params.filters.almacen && { warehouseId: params.filters.almacen }),
  };
  const [rows, total] = await Promise.all([
    db.stockMove.findMany({
      where,
      include: { document: true, warehouse: true, lot: true },
      orderBy: { id: "desc" },
      ...pageArgs(params),
    }),
    db.stockMove.count({ where }),
  ]);
  return {
    rows: rows.map((m) => ({
      ...moveRow(ctx, m),
      documentId: m.documentId,
      folio: m.document.folio,
    })),
    total,
  };
}

export async function listDocuments({ companyId }: Ctx, params: ListParams) {
  const { q, filters } = params;
  const type = Object.entries(DOCUMENT_TYPES).find(([slug]) => slug === filters.tipo)?.[1].type;
  const status = (["DRAFT", "CONFIRMED", "CANCELLED"] as const).find((s) => s === filters.estado);
  const days = inDays(params);
  const where = {
    companyId,
    type,
    status,
    ...(filters.sucursal && {
      OR: [
        { warehouse: { branchId: filters.sucursal } },
        { toWarehouse: { branchId: filters.sucursal } },
      ],
    }),
    AND: [
      { OR: [{ folio: contains(q) }, { reason: contains(q) }] },
      // La fecha que se muestra: cuando se confirmó o, si es borrador, cuando se creó.
      ...(days ? [{ OR: [{ confirmedAt: days }, { confirmedAt: null, createdAt: days }] }] : []),
    ],
  };
  const [rows, total] = await Promise.all([
    db.stockDocument.findMany({
      where,
      include: { warehouse: true, toWarehouse: true },
      orderBy: sortBy<Prisma.StockDocumentOrderByWithRelationInput>(
        params,
        {
          folio: (folio) => ({ folio }),
          fecha: (sort) => ({
            confirmedAt: { sort, nulls: sort === "asc" ? "last" : "first" },
          }),
          almacen: (name) => ({ warehouse: { name } }),
        },
        [{ createdAt: "desc" }, { id: "asc" }],
      ),
      ...pageArgs(params),
    }),
    db.stockDocument.count({ where }),
  ]);
  return {
    rows: rows.map((d) => ({
      id: d.id,
      folio: d.folio,
      type: typeInfo(d.type).label,
      status: d.status,
      warehouse: d.toWarehouse ? `${d.warehouse.name} → ${d.toWarehouse.name}` : d.warehouse.name,
      reason: d.reason,
      date: formatDateTime(d.confirmedAt ?? d.createdAt),
    })),
    total,
  };
}

/** Cuántos movimientos generó un documento de otro módulo; su motivo lleva el folio. */
export const countDocuments = ({ companyId }: Ctx, folio: string) =>
  db.stockDocument.count({ where: { companyId, reason: contains(folio) } });

/** Documento con la forma que espera el formulario. */
export async function getDocument(ctx: Ctx, id: string) {
  const d = await db.stockDocument.findFirst({
    where: { id, companyId: ctx.companyId },
    include: {
      warehouse: true,
      toWarehouse: true,
      lines: { include: { product: true }, orderBy: { position: "asc" } },
      moves: { include: { product: true, warehouse: true, lot: true }, orderBy: { id: "asc" } },
      sale: { select: { id: true, folio: true } },
      saleReturn: { select: { sale: { select: { id: true, folio: true } } } },
      receipt: { select: { purchase: { select: { id: true, folio: true } } } },
      purchaseReturn: { select: { purchase: { select: { id: true, folio: true } } } },
    },
  });
  if (!d) return null;
  const sale = d.sale ?? d.saleReturn?.sale;
  const purchase = d.receipt?.purchase ?? d.purchaseReturn?.purchase;
  const values: DocumentValues = {
    type: d.type,
    warehouseId: d.warehouseId,
    toWarehouseId: d.toWarehouseId ?? "",
    reason: d.reason,
    lines: d.lines.map((l) => ({
      productId: l.productId,
      productLabel: `${l.product.name} · ${l.product.sku}`,
      quantity: l.quantity.toFixed(),
      lotCode: l.lotCode ?? "",
      expiresAt: dateText(l.expiresAt),
      unitCost: canCost(ctx) && l.unitCost ? decimalText(l.unitCost) : "",
    })),
  };
  const moves = d.moves.map((m) => ({
    ...moveRow(ctx, m),
    product: `${m.product.name} · ${m.product.sku}`,
  }));
  return {
    folio: d.folio,
    status: d.status,
    automatic: d.automatic,
    branchId: d.warehouse.branchId,
    values,
    warehouse: d.warehouse.name,
    toWarehouse: d.toWarehouse?.name,
    moves,
    sale,
    purchase,
  };
}
