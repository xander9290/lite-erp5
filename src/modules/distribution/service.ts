import "server-only";
import { audit } from "@/core/audit";
import type { Ctx } from "@/core/context";
import { db, type Tx } from "@/core/db";
import { ConfirmError, UserError } from "@/core/errors";
import type { STAGES } from "@/core/shipping";
import type { Prisma } from "@/generated/prisma/client";
import type { DeliveryInput } from "./schemas";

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
    // Sin surtido previo se entregó en mostrador: ahí no hay etapa a la cual regresar.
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

export const pickOrder = (ctx: Ctx, id: string) =>
  db.$transaction((tx) =>
    moveOrder(tx, ctx, id, "TO_PICK", "PICKED", { pickedAt: new Date(), pickedById: ctx.userId }),
  );

export const deliverOrder = (ctx: Ctx, id: string, input: DeliveryInput) =>
  db.$transaction((tx) =>
    moveOrder(
      tx,
      ctx,
      id,
      "PICKED",
      "DELIVERED",
      { deliveredAt: new Date(), deliveredById: ctx.userId },
      input,
    ),
  );

export async function undoPick(ctx: Ctx, id: string, confirmed = false) {
  if (!confirmed) throw new ConfirmError("El pedido volverá a quedar por surtir.");
  await db.$transaction((tx) =>
    moveOrder(tx, ctx, id, "PICKED", "TO_PICK", { pickedAt: null, pickedById: null }),
  );
}

/** Para corregir una entrega registrada por error. */
export async function undoDelivery(ctx: Ctx, id: string, confirmed = false) {
  if (!confirmed) throw new ConfirmError("El pedido volverá a quedar surtido, sin entregar.");
  await db.$transaction(async (tx) => {
    const stop = await tx.tripStop.findFirst({
      where: { saleId: id, companyId: ctx.companyId, delivered: true },
      include: { trip: true },
    });
    if (stop?.trip.status === "ON_ROUTE")
      throw new UserError(`Va en el viaje ${stop.trip.folio}, que sigue en ruta. Deshazla ahí.`);
    await moveOrder(tx, ctx, id, "DELIVERED", "PICKED", ...NOT_DELIVERED);
    // El viaje ya terminó: en la bitácora queda que no se entregó.
    if (stop)
      await tx.tripStop.update({
        where: { id: stop.id },
        data: { delivered: false, receivedBy: null, reason: "Entrega deshecha después del viaje" },
      });
  });
}
