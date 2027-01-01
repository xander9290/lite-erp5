import "server-only";
import type { Ctx } from "@/core/context";
import { db, type Tx } from "@/core/db";
import { UserError } from "@/core/errors";
import { billLabel, type KitchenArea } from "@/core/menu";
import type { Prisma } from "@/generated/prisma/client";
import { kitchenAreas } from "@/modules/products";
import { queueKitchen } from "./receipts";

export const AREAS = ["KITCHEN", "BAR"] as const satisfies KitchenArea[];
export type Area = (typeof AREAS)[number];

/** Envía lo que falta de una venta: una comanda por área. Lo que no se prepara se queda igual. */
export async function sendNew(tx: Tx, { companyId, userId }: Ctx, saleId: string) {
  const lines = await tx.saleLine.findMany({
    where: { saleId, companyId, sentId: null },
    include: { product: true, sale: { include: { warehouse: true } } },
    orderBy: { position: "asc" },
  });
  const areaOf = await kitchenAreas(companyId, tx);
  for (const area of AREAS) {
    const own = lines.filter((l) => areaOf(l.product.categoryId) === area);
    if (!own.length) continue;
    const { branchId } = own[0].sale.warehouse;
    const order = await tx.kitchenOrder.create({
      data: { companyId, branchId, saleId, area, sentById: userId },
    });
    const dishes = [];
    for (const [position, l] of own.entries()) {
      const item = await tx.kitchenItem.create({
        data: {
          companyId,
          orderId: order.id,
          position,
          name: l.name,
          quantity: l.quantity,
          detail: [...(l.modifiers as { name: string }[]).map((m) => m.name), l.note].filter(
            Boolean,
          ),
        },
      });
      await tx.saleLine.update({ where: { id: l.id }, data: { sentId: item.id } });
      dishes.push({ name: l.name, quantity: l.quantity.toFixed(), detail: item.detail });
    }
    await queueKitchen(tx, companyId, { saleId, area }, dishes);
  }
}

/** Minutos de espera. La pantalla se actualiza sola, así que no necesita su reloj. */
export const minutesSince = (at: Date) => Math.floor((Date.now() - at.getTime()) / 60_000);

const RECENT = 12;

/** Lo pendiente de un área en la sucursal activa, primero lo que más espera, y lo último que salió. */
export async function kitchenOrders({ companyId, branchId }: Ctx, area: Area) {
  const where = { companyId, branchId, area };
  const include = {
    items: {
      orderBy: [
        { position: "asc" },
        { cancelledAt: { sort: "asc", nulls: "first" } },
        { id: "asc" },
      ],
    },
    sale: {
      include: { bill: { include: { table: true } }, attendedBy: { include: { user: true } } },
    },
  } satisfies Prisma.KitchenOrderInclude;
  const [pending, done] = await Promise.all([
    db.kitchenOrder.findMany({
      where: { ...where, doneAt: null },
      include,
      orderBy: [{ sentAt: "asc" }, { id: "asc" }],
    }),
    db.kitchenOrder.findMany({
      where: { ...where, doneAt: { not: null } },
      include,
      orderBy: { doneAt: "desc" },
      take: RECENT,
    }),
  ]);
  const show = (o: (typeof pending)[number]) => ({
    id: o.id,
    label: o.sale.bill ? billLabel(o.sale.bill) : o.sale.folio,
    waiter: o.sale.attendedBy.user.name,
    minutes: minutesSince(o.sentAt),
    items: o.items.map((i) => ({
      id: i.id,
      name: i.name,
      quantity: i.quantity.toFixed(),
      detail: i.detail,
      ready: !!i.readyAt,
      cancelled: !!i.cancelledAt,
    })),
  });
  return { pending: pending.map(show), done: done.map(show) };
}

export type KitchenOrder = Awaited<ReturnType<typeof kitchenOrders>>["pending"][number];

async function lockOrder(tx: Tx, { companyId, branchIds }: Ctx, id: string) {
  await tx.$queryRaw`SELECT 1 FROM "KitchenOrder" WHERE "id" = ${id} FOR UPDATE`;
  const order = await tx.kitchenOrder.findFirst({
    where: { id, companyId, branchId: { in: branchIds } },
  });
  if (!order) throw new UserError("La comanda no existe.");
}

/** Marca un platillo; con el último listo, la comanda sale de la pantalla. */
export function setItemReady(ctx: Ctx, id: string, ready: boolean) {
  const { companyId } = ctx;
  return db.$transaction(async (tx) => {
    const found = await tx.kitchenItem.findFirst({ where: { id, companyId } });
    if (!found) throw new UserError("La comanda no existe.");
    const { orderId } = found;
    await lockOrder(tx, ctx, orderId);
    await tx.kitchenItem.updateMany({
      where: { id, cancelledAt: null },
      data: { readyAt: ready ? new Date() : null },
    });
    const left = await tx.kitchenItem.count({
      where: { orderId, readyAt: null, cancelledAt: null },
    });
    await tx.kitchenOrder.update({
      where: { id: orderId },
      data: { doneAt: left ? null : new Date() },
    });
  });
}

/** Comanda completa: lista, o de vuelta a lo pendiente. */
export function setOrderDone(ctx: Ctx, id: string, done: boolean) {
  const at = done ? new Date() : null;
  return db.$transaction(async (tx) => {
    await lockOrder(tx, ctx, id);
    await tx.kitchenItem.updateMany({
      where: { orderId: id, cancelledAt: null, ...(done && { readyAt: null }) },
      data: { readyAt: at },
    });
    await tx.kitchenOrder.update({ where: { id }, data: { doneAt: at } });
  });
}
