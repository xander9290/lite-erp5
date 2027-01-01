import "server-only";
import type { Ctx } from "@/core/context";
import { db } from "@/core/db";
import type { Prisma } from "@/generated/prisma/client";
import { contains, pageArgs, sortBy, type ListParams } from "@/core/list";
import { decimalText, formatMoney } from "@/core/money";
import type { CustomValues } from "@/ui/custom-fields";
import { categoryTree, MAX_LEVELS } from "./category-tree";
import { priceWithTaxes } from "./pricing";
import { SHIPPING_TYPES } from "@/core/shipping";
import type { CatalogKind, CatalogValues, ProductValues } from "./schemas";

export async function listProducts({ companyId }: Ctx, params: ListParams) {
  const { q, filters } = params;
  const tree = categoryTree(await db.category.findMany({ where: { companyId } }));
  const chosen = tree.find((c) => c.id === filters.categoria);
  const where = {
    companyId,
    active: filters.estado !== "archivados",
    // Incluye los productos de sus subcategorías.
    ...(filters.categoria && {
      categoryId: { in: [filters.categoria, ...(chosen?.below ?? [])] },
    }),
    ...(q && { OR: [{ name: contains(q) }, { sku: contains(q) }, { barcode: contains(q) }] }),
  };
  const [rows, total] = await Promise.all([
    db.product.findMany({
      where,
      include: { unit: true, taxes: { include: { tax: true } } },
      orderBy: sortBy<Prisma.ProductOrderByWithRelationInput>(
        params,
        {
          nombre: (name) => ({ name }),
          sku: (sku) => ({ sku }),
          categoria: (name) => ({ category: { name } }),
          precio: (price) => ({ price }),
        },
        [{ name: "asc" }, { id: "asc" }],
      ),
      ...pageArgs(params),
    }),
    db.product.count({ where }),
  ]);
  return {
    rows: rows.map(({ taxes, price, ...p }) => ({
      ...p,
      category: tree.find((c) => c.id === p.categoryId)?.path,
      price: formatMoney(price),
      priceWithTaxes: formatMoney(
        priceWithTaxes(
          price,
          taxes.map((t) => t.tax),
        ),
      ),
    })),
    total,
  };
}

export const searchProducts = async (
  { companyId }: Ctx,
  q: string,
  use?: "isSold" | "isPurchased",
) =>
  (
    await db.product.findMany({
      where: {
        companyId,
        active: true,
        ...(use && { [use]: true }),
        OR: [{ name: contains(q) }, { sku: contains(q) }, { barcode: contains(q) }],
      },
      orderBy: [{ name: "asc" }, { id: "asc" }],
      take: 20,
    })
  ).map((p) => ({
    value: p.id,
    // En una venta o compra el precio base confunde: ahí es otro.
    label: `${p.name} · ${p.sku}${use ? "" : ` · ${formatMoney(p.price)}`}`,
  }));

/** Producto con la forma que espera el formulario. */
export async function getProduct({ companyId }: Ctx, id: string): Promise<ProductValues | null> {
  const p = await db.product.findFirst({
    where: { id, companyId },
    include: { taxes: true, units: { orderBy: { factor: "asc" } } },
  });
  return (
    p && {
      name: p.name,
      type: p.type,
      sku: p.sku,
      barcode: p.barcode ?? "",
      satCode: p.satCode ?? "",
      tracking: p.tracking,
      weightKg: p.weightKg?.toString() ?? "",
      specialCargo: p.specialCargo,
      maybeHazardous: p.maybeHazardous,
      unitId: p.unitId,
      categoryId: p.categoryId ?? "",
      isSold: p.isSold,
      isPurchased: p.isPurchased,
      price: decimalText(p.price),
      units: p.units.map((u) => ({ name: u.name, factor: u.factor.toFixed() })),
      taxIds: p.taxes.map((t) => t.taxId),
      active: p.active,
      custom: p.custom as CustomValues,
    }
  );
}

/** Opciones activas para el formulario, más las que `product` ya usa aunque estén archivadas. */
export async function productOptions({ companyId }: Ctx, product?: ProductValues) {
  const query = (ids: string[] = []) => ({
    where: { companyId, OR: [{ active: true }, { id: { in: ids } }] },
    orderBy: { name: "asc" as const },
  });
  const [units, categories, taxes] = await Promise.all([
    db.unit.findMany(query(product && [product.unitId])),
    db.category.findMany({ where: { companyId } }),
    db.tax.findMany(query(product?.taxIds)),
  ]);
  return {
    units: units.map((u) => ({ value: u.id, label: `${u.name} (${u.symbol})` })),
    categories: categoryTree(categories)
      .filter((c) => c.active || c.id === product?.categoryId)
      .map((c) => ({ value: c.id, label: c.path })),
    taxes: taxes.map((t) => ({
      value: t.id,
      label: t.name,
      rate: t.rate.toFixed(),
      kind: t.kind,
      isDefault: t.isDefault,
    })),
  };
}

export type ProductOptions = Awaited<ReturnType<typeof productOptions>>;

/** Categorías que pueden contener a `id`, o a una nueva. */
export async function parentCategories({ companyId }: Ctx, id?: string) {
  const tree = categoryTree(await db.category.findMany({ where: { companyId } }));
  const current = tree.find((c) => c.id === id);
  return tree
    .filter(
      (c) =>
        c.id === current?.parentId ||
        (c.active &&
          c.id !== id &&
          !current?.below.includes(c.id) &&
          c.level + (current?.height ?? 1) <= MAX_LEVELS),
    )
    .map((c) => ({ value: c.id, label: c.path }));
}

const matches = (text: string, q: string) => text.toLowerCase().includes(q.toLowerCase());

/** Filas de un catálogo con un resumen de sus datos. */
export async function listCatalog({ companyId }: Ctx, kind: CatalogKind, params: ListParams) {
  const where = {
    companyId,
    active: params.filters.estado !== "archivados",
    name: contains(params.q),
  };
  const args = { where, orderBy: { name: "asc" as const }, ...pageArgs(params) };
  switch (kind) {
    case "unidades": {
      const [rows, total] = await Promise.all([db.unit.findMany(args), db.unit.count({ where })]);
      const detail = (u: (typeof rows)[number]) =>
        `${u.symbol} · ${u.allowsDecimals ? "con decimales" : "solo enteros"}`;
      return { rows: rows.map((u) => ({ id: u.id, name: u.name, detail: detail(u) })), total };
    }
    case "categorias": {
      // Se ordenan y buscan por su ruta completa, que no está en la base.
      const found = categoryTree(
        await db.category.findMany({
          where: { companyId },
          include: { _count: { select: { products: true } } },
        }),
      ).filter((c) => c.active === where.active && matches(c.path, params.q));
      const { skip, take } = pageArgs(params);
      const detail = (n: number) => `${n} ${n === 1 ? "producto" : "productos"}`;
      return {
        rows: found
          .slice(skip, skip + take)
          .map((c) => ({ id: c.id, name: c.path, detail: detail(c._count.products) })),
        total: found.length,
      };
    }
    case "impuestos": {
      const [rows, total] = await Promise.all([db.tax.findMany(args), db.tax.count({ where })]);
      const detail = (t: (typeof rows)[number]) =>
        `${t.rate.toFixed()} % · ${t.kind === "TRANSFER" ? "traslado" : "retención"}` +
        (t.isDefault ? " · predeterminado" : "");
      return { rows: rows.map((t) => ({ id: t.id, name: t.name, detail: detail(t) })), total };
    }
    case "plazos": {
      const [rows, total] = await Promise.all([
        db.paymentTerm.findMany({ ...args, orderBy: [{ days: "asc" }, { name: "asc" }] }),
        db.paymentTerm.count({ where }),
      ]);
      return {
        rows: rows.map((t) => ({ id: t.id, name: t.name, detail: `${t.days} días` })),
        total,
      };
    }
    case "envios": {
      const [rows, total] = await Promise.all([
        db.shippingMethod.findMany(args),
        db.shippingMethod.count({ where }),
      ]);
      return {
        rows: rows.map((m) => ({ id: m.id, name: m.name, detail: SHIPPING_TYPES[m.type].label })),
        total,
      };
    }
  }
}

export async function getCatalog(
  { companyId }: Ctx,
  kind: CatalogKind,
  id: string,
): Promise<CatalogValues | null> {
  const where = { id, companyId };
  switch (kind) {
    case "unidades": {
      const u = await db.unit.findFirst({
        where,
        select: { name: true, symbol: true, satCode: true, allowsDecimals: true, active: true },
      });
      return u && { kind, values: { ...u, satCode: u.satCode ?? "" } };
    }
    case "categorias": {
      const c = await db.category.findFirst({ where });
      return c && { kind, values: { name: c.name, parentId: c.parentId ?? "", active: c.active } };
    }
    case "impuestos": {
      const t = await db.tax.findFirst({
        where,
        select: {
          name: true,
          rate: true,
          kind: true,
          satTax: true,
          isDefault: true,
          active: true,
        },
      });
      return t && { kind, values: { ...t, satTax: t.satTax ?? "", rate: t.rate.toFixed() } };
    }
    case "plazos": {
      const t = await db.paymentTerm.findFirst({ where });
      return t && { kind, values: { name: t.name, days: String(t.days), active: t.active } };
    }
    case "envios": {
      const m = await db.shippingMethod.findFirst({ where });
      return m && { kind, values: { name: m.name, type: m.type, active: m.active } };
    }
  }
}
