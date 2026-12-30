import "server-only";
import type { Ctx } from "@/core/context";
import { db } from "@/core/db";
import { contains, pageArgs, type ListParams } from "@/core/list";
import { decimalText, formatMoney } from "@/core/money";
import type { CustomValues } from "@/ui/custom-fields";
import { priceWithTaxes } from "./pricing";
import type { CatalogKind, CatalogValues, ProductValues } from "./schemas";

export async function listProducts({ companyId }: Ctx, params: ListParams) {
  const { q, filters } = params;
  const where = {
    companyId,
    active: filters.estado !== "archivados",
    ...(filters.categoria && { categoryId: filters.categoria }),
    ...(q && { OR: [{ name: contains(q) }, { sku: contains(q) }, { barcode: contains(q) }] }),
  };
  const [rows, total] = await Promise.all([
    db.product.findMany({
      where,
      include: { unit: true, category: true, taxes: { include: { tax: true } } },
      orderBy: [{ name: "asc" }, { id: "asc" }],
      ...pageArgs(params),
    }),
    db.product.count({ where }),
  ]);
  return {
    rows: rows.map(({ taxes, price, ...p }) => ({
      ...p,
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
  const p = await db.product.findFirst({ where: { id, companyId }, include: { taxes: true, units: { orderBy: { factor: "asc" } } } });
  return (
    p && {
      name: p.name,
      type: p.type,
      sku: p.sku,
      barcode: p.barcode ?? "",
      tracking: p.tracking,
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
    db.category.findMany(query(product && [product.categoryId])),
    db.tax.findMany(query(product?.taxIds)),
  ]);
  return {
    units: units.map((u) => ({ value: u.id, label: `${u.name} (${u.symbol})` })),
    categories: categories.map((c) => ({ value: c.id, label: c.name })),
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
      const [rows, total] = await Promise.all([
        db.category.findMany({ ...args, include: { _count: { select: { products: true } } } }),
        db.category.count({ where }),
      ]);
      const detail = (n: number) => `${n} ${n === 1 ? "producto" : "productos"}`;
      return {
        rows: rows.map((c) => ({ id: c.id, name: c.name, detail: detail(c._count.products) })),
        total,
      };
    }
    case "impuestos": {
      const [rows, total] = await Promise.all([db.tax.findMany(args), db.tax.count({ where })]);
      const detail = (t: (typeof rows)[number]) =>
        `${t.rate.toFixed()} % · ${t.kind === "TRANSFER" ? "traslado" : "retención"}` +
        (t.isDefault ? " · predeterminado" : "");
      return { rows: rows.map((t) => ({ id: t.id, name: t.name, detail: detail(t) })), total };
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
        select: { name: true, symbol: true, allowsDecimals: true, active: true },
      });
      return u && { kind, values: u };
    }
    case "categorias": {
      const c = await db.category.findFirst({ where, select: { name: true, active: true } });
      return c && { kind, values: c };
    }
    case "impuestos": {
      const t = await db.tax.findFirst({
        where,
        select: { name: true, rate: true, kind: true, isDefault: true, active: true },
      });
      return t && { kind, values: { ...t, rate: t.rate.toFixed() } };
    }
  }
}
