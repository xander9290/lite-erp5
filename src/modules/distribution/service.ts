import "server-only";
import { audit } from "@/core/audit";
import { assertBranch } from "@/core/branch";
import type { Ctx } from "@/core/context";
import { db, type Tx } from "@/core/db";
import { ConfirmError, UserError } from "@/core/errors";
import { Decimal } from "@/core/money";
import { readyStage, STAGES } from "@/core/shipping";
import type { Prisma } from "@/generated/prisma/client";
import { cancelStock, postStock } from "@/modules/inventory";
import { orderGoods, pending, type OrderLine } from "./goods";
import type { DeliveryInput, Places } from "./schemas";

type Stage = keyof typeof STAGES;

/** Cambia de etapa solo si el pedido sigue en `from`: otra persona pudo moverlo antes. */
export async function moveOrder(
  tx: Tx,
  ctx: Ctx,
  id: string,
  from: Stage,
  stage: Stage,
  data: Prisma.SaleUncheckedUpdateManyInput,
  notes: { receivedBy?: string | null; deliveryNotes?: string | null } = {},
  /** Lo que se anota en el historial además de la etapa. */
  extra: { reason?: string; evidence?: string } = {},
) {
  const { count } = await tx.sale.updateMany({
    // Sin surtido previo se entregó al confirmar: ahí no hay etapa a la cual regresar.
    where: {
      id,
      companyId: ctx.companyId,
      stage: from,
      ...(from === "DELIVERED" && { NOT: { pickedAt: null } }),
    },
    data: { stage, ...data, ...notes },
  });
  if (!count) throw new UserError("El pedido ya cambió de etapa. Recarga la página.");
  await audit(tx, ctx, "update", "sale", id, { stage, ...notes, ...extra });
}

/** Lo que se borra del pedido cuando su entrega se deshace. */
export const NOT_DELIVERED = [
  { deliveredAt: null, deliveredById: null },
  { receivedBy: null, deliveryNotes: null },
] as const;

const LONG = { timeout: 30_000 };

type Data = Prisma.SaleUncheckedUpdateManyInput;
type Notes = Parameters<typeof moveOrder>[6];

/** Las etapas de un pedido, que solo mueve quien trabaja en su sucursal. En viaje no aplica. */
async function stepsOf(tx: Tx, ctx: Ctx, id: string) {
  const sale = await tx.sale.findFirst({ where: { id, companyId: ctx.companyId } });
  if (!sale) return null;
  await assertBranch(tx, ctx, sale.warehouseId);
  return sale.pickSteps;
}

/** Las líneas de la salida con las ubicaciones elegidas, que deben sumar lo que se surte. */
function placed(left: (OrderLine & { left: Decimal })[], places: Places) {
  if (places.some((p) => !left.some((l) => l.id === p.saleLineId)))
    throw new UserError("Un producto no es de este pedido o ya se devolvió.");
  return left.flatMap(({ id, productId, lotCode, left, name, symbol }) => {
    const rows = places.filter((p) => p.saleLineId === id);
    const total = rows.reduce((sum, p) => sum.plus(p.quantity), new Decimal(0));
    if (!total.equals(left))
      throw new UserError(
        `${name}: anotaste ${total.toFixed()} ${symbol} y se surten ${left.toFixed()}.`,
      );
    return rows.map((p) => ({
      productId,
      lotCode,
      quantity: new Decimal(p.quantity),
      locationId: p.locationId || null,
    }));
  });
}

/**
 * Saca del almacén lo apartado, sin lo que ya se devolvió, y pasa el pedido a `stage`. Sin
 * `places`, lo toma en el orden de las ubicaciones.
 */
async function takeOut(
  tx: Tx,
  ctx: Ctx,
  id: string,
  stage: Stage,
  { data = {}, notes, places }: { data?: Data; notes?: Notes; places?: Places } = {},
) {
  const { companyId } = ctx;
  // Primero cambia de etapa: bloquea la venta y deja de contar como apartado.
  await moveOrder(
    tx,
    ctx,
    id,
    "TO_PICK",
    stage,
    { pickedAt: new Date(), pickedById: ctx.userId, ...data },
    notes,
  );
  const { folio, warehouseId, lines } = await tx.sale.findUniqueOrThrow({
    where: { id, companyId },
    include: { lines: orderGoods },
  });
  const left = pending(lines);
  if (!left.length) throw new UserError("Ya se devolvió completo: no hay nada que surtir.");
  const stock = await postStock(tx, ctx, {
    type: "OUT",
    warehouseId,
    reason: `Venta ${folio}`,
    picking: true,
    exact: !!places,
    lines: places
      ? placed(left, places)
      : left.map(({ productId, left, lotCode }) => ({ productId, quantity: left, lotCode })),
  });
  await tx.sale.update({ where: { id, companyId }, data: { stockDocumentId: stock.id } });
  for (const [productId, unitCost] of stock.costs)
    await tx.saleLine.updateMany({
      where: { saleId: id, companyId, productId },
      data: { unitCost },
    });
}

/** Regresa al almacén lo surtido, otra vez apartado, y el pedido a por surtir. */
async function putBack(tx: Tx, ctx: Ctx, id: string, from: Stage, data: Data = {}, notes?: Notes) {
  const { companyId } = ctx;
  await moveOrder(
    tx,
    ctx,
    id,
    from,
    "TO_PICK",
    { pickedAt: null, pickedById: null, ...data },
    notes,
  );
  const { stockDocumentId, returns } = await tx.sale.findUniqueOrThrow({
    where: { id, companyId },
    include: { returns: { where: { cancelledAt: null, NOT: { stockDocumentId: null } } } },
  });
  if (returns.length)
    throw new UserError(`${returns[0].folio} ya regresó mercancía al almacén. Anúlala primero.`);
  if (stockDocumentId) await cancelStock(tx, ctx, stockDocumentId);
  await tx.sale.update({ where: { id, companyId }, data: { stockDocumentId: null } });
}

export const pickOrder = (ctx: Ctx, id: string, places?: Places) =>
  db.$transaction(async (tx) => {
    if ((await stepsOf(tx, ctx, id)) === 2)
      throw new UserError("Este pedido se surte y se entrega en un solo paso.");
    await takeOut(tx, ctx, id, "PICKED", { places });
  }, LONG);

export async function undoPick(ctx: Ctx, id: string, confirmed = false) {
  if (!confirmed)
    throw new ConfirmError(
      "La mercancía regresará al almacén, apartada, y el pedido a por surtir.",
    );
  await db.$transaction(async (tx) => {
    await stepsOf(tx, ctx, id);
    await putBack(tx, ctx, id, "PICKED");
  }, LONG);
}

/** Revisado o empacado: solo en pedidos de cuatro etapas. */
export const checkOrder = (ctx: Ctx, id: string) =>
  db.$transaction(async (tx) => {
    if ((await stepsOf(tx, ctx, id)) !== 4) throw new UserError("Este pedido no lleva revisión.");
    await moveOrder(tx, ctx, id, "PICKED", "CHECKED", {
      checkedAt: new Date(),
      checkedById: ctx.userId,
    });
  });

export async function undoCheck(ctx: Ctx, id: string, confirmed = false) {
  if (!confirmed) throw new ConfirmError("El pedido volverá a quedar surtido, sin revisar.");
  await db.$transaction(async (tx) => {
    await stepsOf(tx, ctx, id);
    await moveOrder(tx, ctx, id, "CHECKED", "PICKED", { checkedAt: null, checkedById: null });
  });
}

export const deliverOrder = (ctx: Ctx, id: string, input: DeliveryInput, places?: Places) =>
  db.$transaction(async (tx) => {
    const from = readyStage(await stepsOf(tx, ctx, id));
    const data = { deliveredAt: new Date(), deliveredById: ctx.userId };
    // En dos etapas, surtir y entregar es lo mismo.
    if (from === "TO_PICK") await takeOut(tx, ctx, id, "DELIVERED", { data, notes: input, places });
    else if (places) throw new UserError("Este pedido se surte antes de entregarlo.");
    else await moveOrder(tx, ctx, id, from, "DELIVERED", data, input);
  }, LONG);

/** Para corregir una entrega registrada por error. */
export async function undoDelivery(ctx: Ctx, id: string, confirmed = false) {
  await db.$transaction(async (tx) => {
    const to = readyStage(await stepsOf(tx, ctx, id));
    if (!confirmed)
      throw new ConfirmError(
        to === "TO_PICK"
          ? "La mercancía regresará al almacén, apartada, y el pedido a por surtir."
          : `El pedido volverá a quedar ${STAGES[to].toLowerCase()}, sin entregar.`,
      );
    const stop = await tx.tripStop.findFirst({
      where: { saleId: id, companyId: ctx.companyId, delivered: true },
      include: { trip: true },
    });
    if (stop?.trip.status === "ON_ROUTE")
      throw new UserError(`Va en el viaje ${stop.trip.folio}, que sigue en ruta. Deshazla ahí.`);
    if (to === "TO_PICK") await putBack(tx, ctx, id, "DELIVERED", ...NOT_DELIVERED);
    else await moveOrder(tx, ctx, id, "DELIVERED", to, ...NOT_DELIVERED);
    // El viaje ya terminó: en la bitácora queda que no se entregó.
    if (stop)
      await tx.tripStop.update({
        where: { id: stop.id },
        data: { delivered: false, receivedBy: null, reason: "Entrega deshecha después del viaje" },
      });
  }, LONG);
}
