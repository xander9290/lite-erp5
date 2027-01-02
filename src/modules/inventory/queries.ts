import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { listedBranch, openedBranch, seesBranch } from "@/core/branch";
import type { Ctx } from "@/core/context";
import { dateText, formatDateTime } from "@/core/dates";
import { db } from "@/core/db";
import {
  contains,
  inDays,
  likePattern,
  matching,
  pageArgs,
  searches,
  sortBy,
  type ListParams,
} from "@/core/list";
import { decimalText, formatMoney, type Decimal } from "@/core/money";
import { can } from "@/core/permissions";
import { allocate, byCode } from "./locations";
import { reserved, reservedRows } from "./reserved";
import { carriedBy, onRoute, unreceived } from "./carried";
import { lineKey, pendingOf, transit, transitRows } from "./transit";
import {
  DOCUMENT_TYPES,
  typeInfo,
  type DocumentValues,
  type LocationValues,
  type WarehouseValues,
} from "./schemas";

const canCost = (ctx: Ctx) => can(ctx.permissions, "stock.cost");

export async function listWarehouses({ companyId }: Ctx, params: ListParams) {
  const where = {
    companyId,
    active: params.filters.estado !== "archivados",
    ...matching(params, (q) => [{ name: contains(q) }]),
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

export async function getWarehouse(
  { companyId }: Ctx,
  id: string,
): Promise<WarehouseValues | null> {
  const warehouse = await db.warehouse.findFirst({
    where: { id, companyId },
    select: {
      name: true,
      branchId: true,
      allowNegative: true,
      pickSteps: true,
      usesLocations: true,
      locations: { select: { id: true, code: true, description: true, active: true } },
      active: true,
    },
  });
  return (
    warehouse && {
      ...warehouse,
      locations: warehouse.locations.sort((x, y) => byCode(x.code, y.code)),
      pickSteps: String(warehouse.pickSteps) as WarehouseValues["pickSteps"],
    }
  );
}

/** Almacenes activos para elegir, más los que `current` ya usa; de toda la empresa o de `branchId`. */
export async function warehouseOptions(
  { companyId }: Ctx,
  {
    branchId,
    usesLocations,
    current = [],
  }: { branchId?: string; usesLocations?: boolean; current?: string[] } = {},
) {
  const rows = await db.warehouse.findMany({
    where: { companyId, branchId, usesLocations, OR: [{ active: true }, { id: { in: current } }] },
    include: { branch: true },
    orderBy: { name: "asc" },
  });
  const several = rows.some((w) => w.branchId !== rows[0].branchId);
  return rows.map((w) => ({
    value: w.id,
    label: several ? `${w.name} · ${w.branch.name}` : w.name,
  }));
}

/** ¿Algún almacén usa ubicaciones? Si no, no se muestra esa columna. */
export const usesLocations = async ({ companyId }: Ctx) =>
  !!(await db.warehouse.findFirst({ where: { companyId, usesLocations: true } }));

/** Ubicaciones para elegir, de los almacenes que las usan. */
export async function locationOptions({ companyId }: Ctx) {
  const rows = await db.location.findMany({
    where: { companyId, active: true, warehouse: { usesLocations: true } },
  });
  return rows
    .sort((a, b) => byCode(a.code, b.code))
    .map((l) => ({
      value: l.id,
      label: [l.code, l.description].filter(Boolean).join(" · "),
      warehouseId: l.warehouseId,
    }));
}

/** Ubicaciones de los almacenes que las usan, en el orden en que se recorren. */
export async function listLocations({ companyId }: Ctx, params: ListParams) {
  const found = await db.location.findMany({
    where: {
      companyId,
      active: params.filters.estado !== "archivadas",
      warehouseId: params.filters.almacen || undefined,
      warehouse: { usesLocations: true },
      ...matching(params, (q) => [{ code: contains(q) }, { description: contains(q) }]),
    },
    include: { warehouse: true },
  });
  // La base pondría A-10 antes que A-2.
  found.sort((a, b) => byCode(a.warehouse.name, b.warehouse.name) || byCode(a.code, b.code));
  const { skip, take } = pageArgs(params);
  return { rows: found.slice(skip, skip + take), total: found.length };
}

export const getLocation = ({ companyId }: Ctx, id: string): Promise<LocationValues | null> =>
  db.location.findFirst({
    where: { id, companyId, warehouse: { usesLocations: true } },
    select: { warehouseId: true, code: true, description: true, active: true },
  });

/** Lo que hay en una ubicación, por producto y lote. */
export async function getLocationStock(ctx: Ctx, id: string) {
  const { companyId } = ctx;
  const location = await db.location.findFirst({
    where: { id, companyId, warehouse: { usesLocations: true } },
    include: { warehouse: true, usualFor: true },
  });
  if (!location) return null;
  const { warehouse } = location;
  const sums = await db.stockMove.groupBy({
    by: ["productId", "lotId"],
    where: { companyId, locationId: id },
    _sum: { quantity: true },
    having: { quantity: { _sum: { not: 0 } } },
  });
  const [products, lots] = await Promise.all([
    db.product.findMany({
      where: { companyId, id: { in: sums.map((s) => s.productId) } },
      include: { unit: true },
    }),
    db.lot.findMany({ where: { companyId, id: { in: sums.flatMap((s) => s.lotId ?? []) } } }),
  ]);
  const movable = warehouse.active && ctx.branchIds.includes(warehouse.branchId);
  return {
    code: location.code,
    warehouseId: warehouse.id,
    products: products.length,
    rows: sums
      .map(({ productId, lotId, _sum }) => {
        const product = products.find((p) => p.id === productId)!;
        return {
          productId,
          name: product.name,
          sku: product.sku,
          unit: product.unit.symbol,
          usual: location.usualFor.some((m) => m.productId === productId),
          lotCode: lots.find((l) => l.id === lotId)?.code ?? "",
          quantity: _sum.quantity!.toFixed(),
          movable,
        };
      })
      .sort((a, b) => byCode(a.name, b.name) || byCode(a.lotCode, b.lotCode)),
  };
}

/** Ubicación habitual de cada producto en cada almacén que las usa. */
export async function usualLocations({ companyId }: Ctx, productIds: string[]) {
  const rows = await db.stockMinimum.findMany({
    where: {
      companyId,
      productId: { in: productIds },
      location: { active: true },
      warehouse: { usesLocations: true },
    },
  });
  return rows.map(({ productId, warehouseId, locationId }) => ({
    productId,
    warehouseId,
    locationId: locationId!,
  }));
}

/**
 * De qué ubicaciones tomar cada línea, repartidas igual que al registrar la salida; si ya salió
 * con `documentId`, de cuáles se tomó. `null` si el almacén no usa ubicaciones.
 */
export async function pickPlan(
  { companyId }: Ctx,
  warehouseId: string,
  lines: { productId: string; lotCode: string | null; quantity: Decimal }[],
  documentId?: string,
) {
  const locations = await db.location.findMany({
    where: { companyId, warehouseId, warehouse: { usesLocations: true } },
  });
  const warehouse = { id: warehouseId, companyId, usesLocations: true };
  if (!locations.length && !(await db.warehouse.count({ where: warehouse }))) return null;
  const sums = await db.stockMove.groupBy({
    by: ["productId", "lotId", "locationId"],
    where: {
      companyId,
      warehouseId,
      productId: { in: lines.map((l) => l.productId) },
      ...(documentId && { documentId, quantity: { lt: 0 } }),
    },
    _sum: { quantity: true },
  });
  const lots = await db.lot.findMany({
    where: { companyId, id: { in: sums.flatMap((s) => s.lotId ?? []) } },
  });
  const codes = new Map(locations.map((l) => [l.id, l.code]));
  const spots = new Map<string, Map<string | null, Decimal>>();
  const spotsOf = (productId: string, lotCode: string | null) => {
    const key = JSON.stringify([productId, lotCode]);
    if (!spots.has(key)) spots.set(key, new Map());
    return spots.get(key)!;
  };
  for (const s of sums)
    spotsOf(s.productId, lots.find((l) => l.id === s.lotId)?.code ?? null).set(
      s.locationId,
      documentId ? s._sum.quantity!.negated() : s._sum.quantity!,
    );
  return lines.map(({ productId, lotCode, quantity }) => {
    const spot = spotsOf(productId, lotCode);
    return allocate(spot, quantity, (id) => codes.get(id) ?? "").map((p) => {
      // Lo que toma una línea ya no está para la siguiente.
      if (p.locationId) spot.set(p.locationId, spot.get(p.locationId)!.minus(p.quantity));
      return { ...p, code: p.locationId ? (codes.get(p.locationId) ?? "") : "" };
    });
  });
}

/** Existencia de un producto en cada ubicación; `null` si no lleva existencias o nadie las usa. */
export async function getProductLocations(ctx: Ctx, productId: string) {
  const { companyId } = ctx;
  const [product, warehouses] = await Promise.all([
    db.product.findFirst({
      where: { id: productId, companyId, type: "GOOD" },
      include: { unit: true, stockMinimums: true },
    }),
    db.warehouse.findMany({
      where: { companyId, usesLocations: true },
      include: { locations: true },
      orderBy: { name: "asc" },
    }),
  ]);
  if (!product || !warehouses.length) return null;
  const sums = await db.stockMove.groupBy({
    by: ["warehouseId", "locationId", "lotId"],
    where: { companyId, productId, warehouseId: { in: warehouses.map((w) => w.id) } },
    _sum: { quantity: true },
    having: { quantity: { _sum: { not: 0 } } },
  });
  const lots = await db.lot.findMany({ where: { id: { in: sums.flatMap((s) => s.lotId ?? []) } } });
  return {
    name: product.name,
    tracked: product.tracking !== "NONE",
    rows: warehouses.flatMap((w) =>
      sums
        .filter((s) => s.warehouseId === w.id)
        .map((s) => {
          const location = w.locations.find((l) => l.id === s.locationId);
          const quantity = s._sum.quantity!;
          return {
            warehouseId: w.id,
            warehouse: w.name,
            locationId: s.locationId ?? "",
            code: location?.code ?? "",
            description: location?.description ?? "",
            usual: !!location && product.stockMinimums.some((m) => m.locationId === location.id),
            lotCode: lots.find((l) => l.id === s.lotId)?.code ?? "",
            quantity: `${quantity.toFixed()} ${product.unit.symbol}`,
            /** Lo que se puede mover; vacío si está en negativo o es de otra sucursal. */
            movable:
              w.active && quantity.isPositive() && ctx.branchIds.includes(w.branchId)
                ? quantity.toFixed()
                : "",
          };
        })
        // Lo que no tiene ubicación, al final.
        .sort(
          (a, b) =>
            Number(!a.code) - Number(!b.code) ||
            byCode(a.code, b.code) ||
            byCode(a.lotCode, b.lotCode),
        ),
    ),
  };
}

/** ¿Algún producto lleva lotes o series? Si no, no se muestran esas columnas. */
export const usesLots = async ({ companyId }: Ctx) =>
  !!(await db.product.findFirst({ where: { companyId, tracking: { not: "NONE" } } }));

/** Bienes activos con receta, y lo que lleva una tanda. */
export const preparable = async ({ companyId }: Ctx) =>
  (
    await db.product.findMany({
      where: { companyId, active: true, type: "GOOD", ingredients: { some: {} } },
      include: {
        unit: true,
        ingredients: {
          orderBy: { position: "asc" },
          include: { ingredient: { include: { unit: true } } },
        },
      },
      orderBy: { name: "asc" },
    })
  ).map((p) => ({
    value: p.id,
    label: `${p.name} · ${p.sku}`,
    symbol: p.unit.symbol,
    yields: p.recipeYield.toFixed(),
    ingredients: p.ingredients.map((r) => ({
      name: r.ingredient.name,
      symbol: r.ingredient.unit.symbol,
      quantity: r.quantity.toFixed(),
    })),
  }));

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

/** Lo disponible (existencia menos apartado) por producto, almacén y lote; primero los lotes que caducan antes. */
export async function availableStock({ companyId }: Ctx, productIds: string[]) {
  const sums = await db.stockMove.groupBy({
    by: ["productId", "warehouseId", "lotId"],
    where: { companyId, productId: { in: productIds } },
    _sum: { quantity: true },
  });
  const [lots, held] = await Promise.all([
    db.lot.findMany({ where: { companyId, productId: { in: productIds } } }),
    reservedRows(db, companyId, productIds),
  ]);
  // Donde se permiten negativos puede haber apartado sin ningún movimiento.
  const all = [
    ...sums.map((s) => ({ ...s, quantity: s._sum.quantity! })),
    ...held.map((r) => ({ ...r, quantity: r.quantity.negated() })),
  ];
  const free = new Map<string, (typeof all)[number]>();
  for (const s of all) {
    const key = `${s.productId}/${s.warehouseId}/${s.lotId}`;
    free.set(key, { ...s, quantity: s.quantity.plus(free.get(key)?.quantity ?? 0) });
  }
  return [...free.values()]
    .filter((s) => !s.quantity.isZero())
    .map((s) => {
      const lot = lots.find((l) => l.id === s.lotId);
      return {
        productId: s.productId,
        warehouseId: s.warehouseId,
        quantity: s.quantity.toFixed(),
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

/** Lo disponible que falta para llegar al mínimo de cada producto en un almacén. */
export async function belowMinimum({ companyId }: Ctx, warehouseId: string) {
  const [minimums, sums] = await Promise.all([
    db.stockMinimum.findMany({
      where: {
        companyId,
        warehouseId,
        NOT: { minimum: null },
        product: { active: true, isPurchased: true },
      },
      orderBy: { product: { name: "asc" } },
    }),
    db.stockMove.groupBy({
      by: ["productId"],
      where: { companyId, warehouseId },
      _sum: { quantity: true },
    }),
  ]);
  const productIds = minimums.map((m) => m.productId);
  const [reserves, onTheWay] = await Promise.all([
    reservedRows(db, companyId, productIds),
    transitRows(db, companyId, productIds),
  ]);
  // Lo apartado hace falta y lo que viene en camino, no.
  const held = [
    ...reserves,
    ...onTheWay.map((t) => ({ ...t, quantity: t.quantity.negated() })),
  ].filter((r) => r.warehouseId === warehouseId);
  return minimums
    .map(({ productId, minimum }) => ({
      productId,
      missing: held
        .filter((r) => r.productId === productId)
        .reduce(
          (sum, r) => sum.plus(r.quantity),
          minimum!.minus(sums.find((s) => s.productId === productId)?._sum.quantity ?? 0),
        ),
    }))
    .filter((m) => m.missing.greaterThan(0));
}

/** Lo que hay, lo apartado y lo disponible, con su unidad. */
const freeText = (quantity: Decimal, held: Decimal, symbol: string) => ({
  quantity: `${quantity.toFixed()} ${symbol}`,
  reserved: held.isZero() ? "" : `${held.toFixed()} ${symbol}`,
  available: `${quantity.minus(held).toFixed()} ${symbol}`,
});

/** Una fila por producto y almacén. */
export async function listStock(ctx: Ctx, params: ListParams) {
  const { filters } = params;
  const free = Prisma.sql`COALESCE(s.quantity, 0) - COALESCE(t.quantity, 0)`;
  const location = Prisma.sql`CASE WHEN w."usesLocations" THEN COALESCE(k.codes, '') ELSE '' END`;
  const conditions = [
    Prisma.sql`p."companyId" = ${ctx.companyId} AND p."type" = 'GOOD'`,
    // Lo archivado solo aparece si aún tiene existencias.
    Prisma.sql`((p."active" AND w."active") OR COALESCE(s.quantity, 0) <> 0 OR t.quantity > 0 OR e.quantity > 0)`,
  ];
  const found = searches(params).map((q) => {
    const like = likePattern(q);
    return Prisma.sql`p."name" ILIKE ${like} OR p."sku" ILIKE ${like} OR p."barcode" ILIKE ${like} OR ${location} ILIKE ${like}`;
  });
  if (found.length) conditions.push(Prisma.sql`(${Prisma.join(found, " OR ")})`);
  if (filters.almacen) conditions.push(Prisma.sql`w."id" = ${filters.almacen}`);
  if (filters.estado === "con") conditions.push(Prisma.sql`s.quantity > 0`);
  if (filters.estado === "bajo") conditions.push(Prisma.sql`${free} < m."minimum"`);
  if (filters.estado === "apartado") conditions.push(Prisma.sql`t.quantity > 0`);
  if (filters.estado === "transito") conditions.push(Prisma.sql`e.quantity > 0`);
  if (filters.estado === "negativas") conditions.push(Prisma.sql`${free} < 0`);
  const from = Prisma.sql`
    FROM "Product" p
    JOIN "Unit" u ON u."id" = p."unitId"
    JOIN "Warehouse" w ON w."companyId" = p."companyId"
    LEFT JOIN (
      SELECT "productId", "warehouseId", SUM("quantity") AS quantity
      FROM "StockMove" WHERE "companyId" = ${ctx.companyId} GROUP BY 1, 2
    ) s ON s."productId" = p."id" AND s."warehouseId" = w."id"
    LEFT JOIN (
      SELECT "productId", "warehouseId", SUM(quantity) AS quantity
      FROM (${reserved(ctx.companyId)}) r GROUP BY 1, 2
    ) t
      ON t."productId" = p."id" AND t."warehouseId" = w."id"
    LEFT JOIN (
      SELECT "productId", "warehouseId", SUM(quantity) AS quantity
      FROM (${transit(ctx.companyId)}) x GROUP BY 1, 2
    ) e ON e."productId" = p."id" AND e."warehouseId" = w."id"
    LEFT JOIN (
      SELECT "productId", "warehouseId", STRING_AGG("code", ', ' ORDER BY "code") AS codes
      FROM (
        SELECT v."productId", v."warehouseId", l."code"
        FROM "StockMove" v JOIN "Location" l ON l."id" = v."locationId"
        WHERE v."companyId" = ${ctx.companyId}
        GROUP BY 1, 2, 3 HAVING SUM(v."quantity") > 0
      ) c GROUP BY 1, 2
    ) k ON k."productId" = p."id" AND k."warehouseId" = w."id"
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
    reserved: Decimal;
    transit: Decimal;
    minimum: Decimal | null;
    location: string;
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
      apartado: column("COALESCE(t.quantity, 0)"),
      transito: column("COALESCE(e.quantity, 0)"),
      disponible: column("COALESCE(s.quantity, 0) - COALESCE(t.quantity, 0)"),
      minimo: column('m."minimum"'),
      // Lo que no tiene, al final.
      ubicacion: column("k.codes"),
      ...(canCost(ctx) && {
        costo: column('p."cost"'),
        valor: column('p."cost" * COALESCE(s.quantity, 0)'),
      }),
    },
    [Prisma.raw('p."name", p."id", w."name"')],
  );
  const { skip, take } = pageArgs(params);
  const [rows, [{ total }]] = await Promise.all([
    db.$queryRaw<Row[]>`
      SELECT p."id" AS "productId", w."id" AS "warehouseId", p."name", p."sku", u."symbol",
        w."name" AS warehouse, p."cost", COALESCE(s.quantity, 0) AS quantity,
        COALESCE(t.quantity, 0) AS reserved, COALESCE(e.quantity, 0) AS transit, m."minimum", ${location} AS location
      ${from}
      ORDER BY ${Prisma.join(order)}
      LIMIT ${take} OFFSET ${skip}`,
    db.$queryRaw<{ total: number }[]>`SELECT COUNT(*)::int AS total ${from}`,
  ]);
  return {
    rows: rows.map((r) => ({
      ...freeText(r.quantity, r.reserved, r.symbol),
      id: `${r.productId}/${r.warehouseId}`,
      productId: r.productId,
      name: r.name,
      sku: r.sku,
      warehouse: r.warehouse,
      /** Lo que le viene en camino de otra sucursal. */
      transit: r.transit.isZero() ? "" : `${r.transit.toFixed()} ${r.symbol}`,
      minimum: r.minimum?.toFixed(),
      location: r.location,
      alert: r.quantity.lessThan(r.reserved.plus(r.minimum ?? 0)),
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
    include: { unit: true, stockMinimums: { include: { location: true } } },
  });
  if (!product) return null;
  const [warehouses, sums, lots, held, onTheWay] = await Promise.all([
    db.warehouse.findMany({ where: { companyId }, orderBy: { name: "asc" } }),
    db.stockMove.groupBy({
      by: ["warehouseId", "lotId"],
      where: { companyId, productId },
      _sum: { quantity: true },
    }),
    db.lot.findMany({ where: { companyId, productId } }),
    reservedRows(db, companyId, [productId]),
    transitRows(db, companyId, [productId]),
  ]);
  const zero = product.cost.times(0);
  const totalOf = (rows: typeof sums) =>
    rows.reduce((sum, s) => sum.plus(s._sum.quantity ?? 0), zero);
  const total = totalOf(sums);
  const moving = onTheWay.reduce((sum, t) => sum.plus(t.quantity), zero);
  const heldOf = (rows: typeof held) => rows.reduce((sum, r) => sum.plus(r.quantity), zero);
  const texts = (n: Decimal, rows: typeof held) => freeText(n, heldOf(rows), product.unit.symbol);
  return {
    name: product.name,
    tracked: product.tracking !== "NONE",
    total: texts(total, held),
    /** Entre sucursales: no está en ningún almacén, pero cuenta en el valor. */
    transit: moving.isZero() ? "" : `${moving.toFixed()} ${product.unit.symbol}`,
    cost: canCost(ctx) ? formatMoney(product.cost.toDecimalPlaces(4)) : undefined,
    value: canCost(ctx)
      ? formatMoney(product.cost.times(total.plus(moving)).toDecimalPlaces(2))
      : undefined,
    warehouses: warehouses
      .map((w) => ({
        id: w.id,
        name: w.name,
        active: w.active,
        usesLocations: w.usesLocations,
        /** La habitual, si sigue activa. */
        locationId:
          product.stockMinimums.find((m) => m.warehouseId === w.id && m.location?.active)
            ?.locationId ?? "",
        amount: totalOf(sums.filter((s) => s.warehouseId === w.id)),
        minimum:
          product.stockMinimums.find((m) => m.warehouseId === w.id)?.minimum?.toFixed() ?? "",
      }))
      .filter((w) => w.active || !w.amount.isZero())
      .map(({ amount, ...w }) => ({
        ...w,
        ...texts(
          amount,
          held.filter((r) => r.warehouseId === w.id),
        ),
      })),
    lots: sums
      .filter((s) => s.lotId && !s._sum.quantity?.isZero())
      .map((s) => {
        const lot = lots.find((l) => l.id === s.lotId)!;
        return {
          id: `${lot.id}/${s.warehouseId}`,
          code: lot.code,
          expiresAt: dateText(lot.expiresAt),
          warehouse: warehouses.find((w) => w.id === s.warehouseId)!.name,
          ...texts(
            s._sum.quantity ?? zero,
            held.filter((r) => r.lotId === s.lotId && r.warehouseId === s.warehouseId),
          ),
        };
      })
      // Primero lo que caduca antes.
      .sort((a, b) => (a.expiresAt || "9").localeCompare(b.expiresAt || "9")),
  };
}

const moveRow = (
  ctx: Ctx,
  m: Prisma.StockMoveGetPayload<{ include: { warehouse: true; lot: true; location: true } }>,
) => ({
  id: String(m.id),
  date: formatDateTime(m.createdAt),
  warehouse: m.warehouse.name,
  lot: m.lot?.code,
  location: m.location?.code,
  quantity: m.quantity.isPositive() ? `+${m.quantity.toFixed()}` : m.quantity.toFixed(),
  cost: canCost(ctx) ? formatMoney(m.unitCost.toDecimalPlaces(4)) : undefined,
});

/** Historial de movimientos de un producto, del más reciente al más antiguo. */
export async function listMoves(ctx: Ctx, productId: string, params: ListParams) {
  const where = {
    companyId: ctx.companyId,
    productId,
    createdAt: inDays(params),
    document: matching(params, (q) => [{ folio: contains(q) }]),
    ...(params.filters.almacen && { warehouseId: params.filters.almacen }),
  };
  const [rows, total] = await Promise.all([
    db.stockMove.findMany({
      where,
      include: {
        document: { include: { warehouse: true, toWarehouse: true } },
        warehouse: true,
        lot: true,
        location: true,
      },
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
      /** La existencia es de toda la empresa; el documento, de sus sucursales. */
      canOpen: seesBranch(
        ctx,
        m.document.warehouse.branchId,
        ...(m.document.toWarehouse ? [m.document.toWarehouse.branchId] : []),
      ),
    })),
    total,
  };
}

const arrivedAt = (at?: Date | null) => (at ? formatDateTime(at) : "");

/** Lo que salió o entró a una sucursal: un traspaso es de las dos. */
const ofBranch = (warehouse: Prisma.WarehouseWhereInput): Prisma.StockDocumentWhereInput =>
  // Para Prisma, un OR de condiciones vacías no cumple con nada.
  warehouse.branchId ? { OR: [{ warehouse }, { toWarehouse: warehouse }] } : {};

export async function listDocuments(ctx: Ctx, params: ListParams) {
  const { companyId } = ctx;
  const { filters } = params;
  const type = Object.entries(DOCUMENT_TYPES).find(([slug]) => slug === filters.tipo)?.[1].type;
  const status = (["DRAFT", "SENT", "CONFIRMED", "CANCELLED"] as const).find(
    (s) => s === filters.estado,
  );
  const branch = listedBranch(ctx, filters.sucursal);
  const days = inDays(params);
  const where = {
    companyId,
    type,
    status,
    ...(filters.estado === "recibir"
      ? { status: "SENT" as const, toWarehouse: branch }
      : ofBranch(branch)),
    AND: [
      matching(params, (q) => [{ folio: contains(q) }, { reason: contains(q) }]),
      // La fecha que se muestra: cuando se confirmó o, si es borrador, cuando se creó.
      ...(days ? [{ OR: [{ confirmedAt: days }, { confirmedAt: null, createdAt: days }] }] : []),
    ],
  };
  const [rows, total] = await Promise.all([
    db.stockDocument.findMany({
      where,
      include: {
        warehouse: true,
        toWarehouse: true,
        stops: carriedBy,
        // Solo importan para saber si lo entregado ya se recibió.
        moves: { where: { document: { status: "SENT" }, quantity: { gt: 0 } } },
      },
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
      warehouse:
        d.toWarehouse && d.toWarehouseId !== d.warehouseId
          ? `${d.warehouse.name} → ${d.toWarehouse.name}`
          : d.warehouse.name,
      reason: d.reason,
      date: formatDateTime(d.confirmedAt ?? d.createdAt),
      /** Un viaje lo dejó en la sucursal y falta que lo reciba. */
      arrived: d.status === "SENT" ? arrivedAt(unreceived(d)?.visitedAt) : "",
    })),
    total,
  };
}

/** Cuántos movimientos generó un documento de otro módulo; su motivo lleva el folio. */
export const countDocuments = (ctx: Ctx, folio: string, branchId: string) =>
  seesBranch(ctx, branchId)
    ? db.stockDocument.count({
        where: { companyId: ctx.companyId, reason: contains(folio), warehouse: { branchId } },
      })
    : 0;

/** ¿Hay traspasos en camino en la empresa? Si no, no se muestra esa columna. */
export const usesTransit = async ({ companyId }: Ctx) =>
  !!(await db.stockDocument.findFirst({ where: { companyId, status: "SENT" } }));

/** Traspasos que vienen en camino a la sucursal activa. */
export const countIncoming = ({ companyId, branchId }: Ctx) =>
  db.stockDocument.count({ where: { companyId, status: "SENT", toWarehouse: { branchId } } });

const placeOf = ({ name, branch }: { name: string; branch: { name: string; address: string } }) =>
  [`${name} · ${branch.name}`, branch.address].filter(Boolean).join(", ");

/** Documento con la forma que espera el formulario. */
export async function getDocument(ctx: Ctx, id: string) {
  const d = await db.stockDocument.findFirst({
    where: { id, companyId: ctx.companyId, ...ofBranch(openedBranch(ctx)) },
    include: {
      warehouse: { include: { branch: true } },
      toWarehouse: { include: { branch: true } },
      lines: {
        include: { product: { include: { unit: true } }, location: true, toLocation: true },
        orderBy: { position: "asc" },
      },
      moves: {
        include: {
          product: { include: { unit: true } },
          warehouse: true,
          lot: true,
          location: true,
        },
        orderBy: { id: "asc" },
      },
      sale: { select: { id: true, folio: true } },
      saleReturn: { select: { sale: { select: { id: true, folio: true } } } },
      receipt: { select: { purchase: { select: { id: true, folio: true } } } },
      purchaseReturn: { select: { purchase: { select: { id: true, folio: true } } } },
      stops: carriedBy,
    },
  });
  if (!d) return null;
  const [stop] = d.stops;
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
      // En una preparación unas líneas salen y otra entra.
      quantity: `${d.type !== "PREPARE" ? "" : l.produced ? "+" : "-"}${l.quantity.toFixed()}`,
      lotCode: l.lotCode ?? "",
      expiresAt: dateText(l.expiresAt),
      unitCost: canCost(ctx) && l.unitCost ? decimalText(l.unitCost) : "",
      locationId: l.locationId ?? "",
      toLocationId: l.toLocationId ?? "",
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
    /** La que lo recibe, si es un traspaso. */
    toBranchId: d.toWarehouse?.branchId,
    sentAt: d.confirmedAt && formatDateTime(d.confirmedAt),
    receivedAt: d.receivedAt && formatDateTime(d.receivedAt),
    /** El último viaje que lo lleva o lo llevó. */
    trip: stop && {
      id: stop.trip.id,
      folio: stop.trip.folio,
      onRoute: !!onRoute(d),
      carrier: `${stop.trip.driver.name} · ${stop.trip.vehicle.name} · ${stop.trip.vehicle.plates}`,
      result:
        stop.visitedAt &&
        [
          stop.delivered ? "Entregado" : "No entregado",
          formatDateTime(stop.visitedAt),
          stop.delivered ? stop.receivedBy : stop.reason,
          stop.notes,
        ]
          .filter(Boolean)
          .join(" · "),
    },
    /** Lo que sigue en camino, por producto y lote. */
    pending:
      d.status === "SENT"
        ? [...pendingOf(d.moves).values()].map((m) => ({
            key: lineKey(m),
            productId: m.productId,
            name: [m.product.name, m.lot?.code].filter(Boolean).join(" · "),
            quantity: m.quantity.toFixed(),
            symbol: m.product.unit.symbol,
            decimals: m.product.unit.allowsDecimals,
            /** La que propuso quien lo envió. */
            locationId:
              d.lines.find(
                (l) => l.productId === m.productId && (l.lotCode ?? "") === (m.lot?.code ?? ""),
              )?.toLocationId ?? "",
          }))
        : [],
    values,
    /** Código de cada ubicación elegida, por su id. */
    codes: Object.fromEntries(
      d.lines
        .flatMap((l) => [l.location, l.toLocation])
        .flatMap((l) => (l ? [[l.id, l.code]] : [])),
    ) as Record<string, string>,
    /** Unidad de cada producto, por su id. */
    units: Object.fromEntries(d.lines.map((l) => [l.productId, l.product.unit.symbol])),
    warehouse: d.warehouse.name,
    toWarehouse: d.toWarehouse?.name,
    /** Con sucursal y dirección, para la hoja impresa. */
    from: placeOf(d.warehouse),
    to: d.toWarehouse && placeOf(d.toWarehouse),
    moves,
    sale,
    purchase,
  };
}
