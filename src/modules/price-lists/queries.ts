import "server-only";
import type { Ctx } from "@/core/context";
import { db, type Tx } from "@/core/db";
import type { Prisma } from "@/generated/prisma/client";
import { contains, matching, pageArgs, sortBy, type ListParams } from "@/core/list";
import { decimalText, formatMoney, type Decimal } from "@/core/money";
import { adjustPrice, listPrice } from "./pricing";
import type { PriceListValues, ProductTiersValues } from "./schemas";

export async function listPriceLists({ companyId }: Ctx, params: ListParams) {
  const where = {
    companyId,
    active: params.filters.estado !== "archivados",
    ...matching(params, (q) => [{ name: contains(q) }]),
  };
  const [rows, total] = await Promise.all([
    db.priceList.findMany({
      where,
      include: { _count: { select: { contacts: true } } },
      orderBy: sortBy<Prisma.PriceListOrderByWithRelationInput>(
        params,
        {
          nombre: (name) => ({ name }),
          descuento: (discount) => ({ discount }),
          clientes: (_count) => ({ contacts: { _count } }),
        },
        [{ name: "asc" }],
      ),
      ...pageArgs(params),
    }),
    db.priceList.count({ where }),
  ]);
  return {
    rows: rows.map((l) => ({
      id: l.id,
      name: l.name,
      discount: `${l.discount.toFixed()} %`,
      customers: l._count.contacts,
    })),
    total,
  };
}

const priceListValues = (l: {
  name: string;
  discount: Decimal;
  active: boolean;
}): PriceListValues => ({
  name: l.name,
  discount: l.discount.toFixed(),
  active: l.active,
  replacementId: "",
});

export async function getPriceList({ companyId }: Ctx, id: string) {
  const list = await db.priceList.findFirst({
    where: { id, companyId },
    include: { _count: { select: { contacts: true } } },
  });
  if (!list) return null;
  return { values: priceListValues(list), customers: list._count.contacts };
}

/** Listas activas para elegir, más `current` aunque esté archivada. */
export const priceListOptions = async ({ companyId }: Ctx, current?: string) =>
  (
    await db.priceList.findMany({
      where: { companyId, OR: [{ active: true }, { id: current ?? "" }] },
      orderBy: { name: "asc" },
    })
  ).map((l) => ({ value: l.id, label: l.name }));

/** Precios fijos de la lista. Con `percent`, incluye cómo quedarían al ajustarlos. */
export async function listItems(
  { companyId }: Ctx,
  priceListId: string,
  params: ListParams,
  percent?: string,
) {
  const where = {
    companyId,
    priceListId,
    product: matching(params, (q) => [{ name: contains(q) }, { sku: contains(q) }]),
  };
  const [rows, total] = await Promise.all([
    db.priceListItem.findMany({
      where,
      include: { product: { include: { unit: true } } },
      orderBy: [{ product: { name: "asc" } }, { productId: "asc" }, { minQuantity: "asc" }],
      ...pageArgs(params),
    }),
    db.priceListItem.count({ where }),
  ]);
  return {
    rows: rows.map(({ product, ...i }) => ({
      id: `${i.productId}/${i.minQuantity.toFixed()}`,
      productId: i.productId,
      name: product.active ? product.name : `${product.name} (archivado)`,
      sku: product.sku,
      base: formatMoney(product.price),
      from: `${i.minQuantity.toFixed()} ${product.unit.symbol}`,
      price: formatMoney(i.price),
      adjusted: percent && formatMoney(adjustPrice(i.price, percent)),
    })),
    total,
  };
}

/** Precios fijos de un producto en la lista, con la forma que espera el formulario. */
export async function getProductTiers({ companyId }: Ctx, priceListId: string, productId: string) {
  const product = await db.product.findFirst({
    where: { id: productId, companyId },
    include: { priceListItems: { where: { priceListId }, orderBy: { minQuantity: "asc" } } },
  });
  if (!product?.priceListItems.length) return null;
  const values: ProductTiersValues = {
    productId,
    tiers: product.priceListItems.map((t) => ({
      minQuantity: t.minQuantity.toFixed(),
      price: decimalText(t.price),
    })),
  };
  return { name: product.name, base: formatMoney(product.price), values };
}

export type PriceOption = {
  /** "base" o el id de la lista. */
  source: string;
  name: string;
  /** Precio desde cada cantidad, de mayor a menor; el último empieza en cero. */
  tiers: { minQuantity: string; price: string }[];
};

/** Precios que se pueden elegir para cada producto: el base y el de cada lista activa. */
export async function priceOptions(
  companyId: string,
  products: { id: string; price: Decimal }[],
  client: Tx = db,
): Promise<Map<string, PriceOption[]>> {
  const lists = await client.priceList.findMany({
    where: { companyId, active: true },
    include: {
      items: {
        where: { productId: { in: products.map((p) => p.id) } },
        orderBy: { minQuantity: "desc" },
      },
    },
    orderBy: { name: "asc" },
  });
  const from = (minQuantity: string, price: Decimal) => ({ minQuantity, price: price.toFixed() });
  return new Map(
    products.map((p) => [
      p.id,
      [
        { source: "base", name: "Precio base", tiers: [from("0", p.price)] },
        ...lists.map((l) => ({
          source: l.id,
          name: l.name,
          tiers: [
            ...l.items
              .filter((i) => i.productId === p.id)
              .map((i) => from(i.minQuantity.toFixed(), i.price)),
            from("0", listPrice(p.price, { discount: l.discount, tiers: [] }, 0)),
          ],
        })),
      ],
    ]),
  );
}

/** Precio de un producto en cada lista activa, con lo necesario para cambiarlo. */
export async function productPrices({ companyId }: Ctx, productId: string) {
  const [product, lists] = await Promise.all([
    db.product.findFirstOrThrow({ where: { id: productId, companyId }, include: { unit: true } }),
    db.priceList.findMany({
      where: { companyId, active: true },
      include: {
        items: { where: { productId }, orderBy: { minQuantity: "asc" } },
        _count: { select: { contacts: true } },
      },
      orderBy: { name: "asc" },
    }),
  ]);
  const { symbol } = product.unit;
  return {
    base: formatMoney(product.price),
    symbol,
    lists: lists.map((l) => ({
      id: l.id,
      customers: l._count.contacts,
      values: priceListValues(l),
      price: formatMoney(listPrice(product.price, { discount: l.discount, tiers: l.items }, 1)),
      discounted: formatMoney(listPrice(product.price, { discount: l.discount, tiers: [] }, 1)),
      detail: l.items.length
        ? l.items
            .map((t) => `Desde ${t.minQuantity.toFixed()} ${symbol}: ${formatMoney(t.price)}`)
            .join(" · ")
        : l.discount.isZero()
          ? "Igual al precio base"
          : `Base menos ${l.discount.toFixed()} %`,
      tiers: l.items.map((t) => ({
        minQuantity: t.minQuantity.toFixed(),
        price: decimalText(t.price),
      })),
    })),
  };
}

export type ProductPrices = Awaited<ReturnType<typeof productPrices>>;
