import "server-only";
import { audit } from "@/core/audit";
import type { Ctx } from "@/core/context";
import { db, type Tx } from "@/core/db";
import { UserError } from "@/core/errors";
import { Decimal } from "@/core/money";
import { adjustPrice } from "./pricing";
import type { PriceListInput, ProductTiersInput } from "./schemas";

/** Bloquea la lista para que dos cambios de precios simultáneos no se mezclen. */
async function lockList(tx: Tx, { companyId }: Ctx, id: string) {
  await tx.$queryRaw`SELECT 1 FROM "PriceList" WHERE "id" = ${id} FOR UPDATE`;
  const list = await tx.priceList.findFirst({ where: { id, companyId } });
  if (!list) throw new UserError("La lista no existe.");
  return list;
}

export function savePriceList(ctx: Ctx, id: string | null, input: PriceListInput) {
  const { companyId } = ctx;
  const { replacementId, ...data } = input;
  return db.$transaction(async (tx) => {
    let moved = 0;
    if (id) {
      await lockList(tx, ctx, id);
      const customers = await tx.contact.count({ where: { companyId, priceListId: id } });
      if (!data.active && customers) {
        const replacement =
          replacementId &&
          replacementId !== id &&
          (await tx.priceList.findFirst({
            where: { id: replacementId, companyId, active: true },
          }));
        if (!replacement)
          throw new UserError(`Elige a qué lista activa pasan sus clientes (${customers}).`);
        await tx.contact.updateMany({
          where: { companyId, priceListId: id },
          data: { priceListId: replacement.id },
        });
        moved = customers;
      }
    }
    const list = id
      ? await tx.priceList.update({ where: { id, companyId }, data })
      : await tx.priceList.create({ data: { ...data, companyId } });
    await audit(tx, ctx, id ? "update" : "create", "priceList", list.id, {
      ...data,
      ...(moved && { movedCustomers: moved, replacementId }),
    });
    return list;
  });
}

/** Reemplaza los precios fijos de un producto; sin filas, lo saca de la lista. */
export function saveProductTiers(
  ctx: Ctx,
  priceListId: string,
  { productId, tiers }: ProductTiersInput,
  isNew: boolean,
) {
  const { companyId } = ctx;
  return db.$transaction(async (tx) => {
    await lockList(tx, ctx, priceListId);
    const product = await tx.product.findFirst({
      where: { id: productId, companyId },
      include: { unit: true },
    });
    if (!product) throw new UserError("El producto no existe.");
    if (!product.unit.allowsDecimals && tiers.some((t) => !new Decimal(t.minQuantity).isInteger()))
      throw new UserError(`${product.unit.name} solo permite cantidades enteras.`);

    const where = { priceListId, productId, companyId };
    const previous = await tx.priceListItem.findMany({ where, orderBy: { minQuantity: "asc" } });
    if (isNew && previous.length)
      throw new UserError("Ese producto ya está en la lista. Ábrelo para cambiar sus precios.");
    if (isNew && !tiers.length) throw new UserError("Agrega al menos un precio.");

    await tx.priceListItem.deleteMany({ where });
    await tx.priceListItem.createMany({ data: tiers.map((t) => ({ ...t, ...where })) });
    await audit(tx, ctx, "update", "priceList", priceListId, {
      productId,
      previous: previous.map((t) => ({
        minQuantity: t.minQuantity.toFixed(),
        price: t.price.toFixed(),
      })),
      tiers,
    });
  });
}

/** Sube o baja todos los precios fijos de la lista. */
export function adjustPriceList(ctx: Ctx, priceListId: string, percent: string) {
  const { companyId } = ctx;
  return db.$transaction(
    async (tx) => {
      await lockList(tx, ctx, priceListId);
      const items = await tx.priceListItem.findMany({ where: { priceListId, companyId } });
      if (!items.length) throw new UserError("La lista no tiene precios fijos.");
      const changed = items.map((i) => ({ ...i, price: adjustPrice(i.price, percent) }));
      if (changed.some((i) => i.price.isZero()))
        throw new UserError("Con ese porcentaje, algún precio quedaría en cero.");
      await tx.priceListItem.deleteMany({ where: { priceListId, companyId } });
      await tx.priceListItem.createMany({ data: changed });
      await audit(tx, ctx, "update", "priceList", priceListId, {
        percent,
        prices: items.map((i, n) => ({
          productId: i.productId,
          minQuantity: i.minQuantity.toFixed(),
          from: i.price.toFixed(),
          to: changed[n].price.toFixed(),
        })),
      });
    },
    { timeout: 30_000 },
  );
}
