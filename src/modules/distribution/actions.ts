"use server";
import { z } from "zod";
import { action } from "@/core/action";
import { getContext } from "@/core/context";
import { can } from "@/core/permissions";
import { searchOrders } from "./queries";
import { deliverySchema, odometerSchema, pickSchema, tripSchema, visitSchema } from "./schemas";
import * as service from "./service";
import * as trips from "./trips";
import { stampTrip } from "./waybill";

const id = z.string().min(1);
const confirmable = z.object({ id, confirmed: z.boolean() });

export const pickOrder = action("delivery.write", z.object({ id }), (ctx, { id }) =>
  service.pickOrder(ctx, id),
);

export const deliverOrder = action(
  "delivery.write",
  z.object({ id, values: deliverySchema }),
  (ctx, { id, values }) => service.deliverOrder(ctx, id, values),
);

/** Surte de las ubicaciones indicadas, no de las que propone el sistema. */
export const pickFrom = action(
  "delivery.write",
  z.object({ id, values: pickSchema }),
  (ctx, { id, values: { deliver, places, ...values } }) =>
    deliver ? service.deliverOrder(ctx, id, values, places) : service.pickOrder(ctx, id, places),
);

export const undoPick = action("delivery.write", confirmable, (ctx, { id, confirmed }) =>
  service.undoPick(ctx, id, confirmed),
);

export const checkOrder = action("delivery.write", z.object({ id }), (ctx, { id }) =>
  service.checkOrder(ctx, id),
);

export const undoCheck = action("delivery.write", confirmable, (ctx, { id, confirmed }) =>
  service.undoCheck(ctx, id, confirmed),
);

export const undoDelivery = action("delivery.write", confirmable, (ctx, { id, confirmed }) =>
  service.undoDelivery(ctx, id, confirmed),
);

export const saveTrip = action(
  "delivery.write",
  z.object({ id: id.nullable(), values: tripSchema }),
  (ctx, { id, values }) => trips.saveTrip(ctx, id, values),
);

export const stampWaybill = action(
  "waybill.stamp",
  z.object({ tripId: id, replacesId: id.nullable(), confirmed: z.boolean() }),
  (ctx, { confirmed, ...of }) => stampTrip(ctx, of, confirmed),
);

// Con `null`, el servicio revisa que sea la oficina o el chofer del viaje.
export const startTrip = action(
  null,
  confirmable.extend({ values: odometerSchema }),
  (ctx, { id, values, confirmed }) =>
    trips.startTrip(ctx, id, values.odometer, confirmed, values.reason),
);

export const undoStart = action("delivery.write", confirmable, (ctx, { id, confirmed }) =>
  trips.undoStart(ctx, id, confirmed),
);

export const finishTrip = action(
  null,
  z.object({ id, values: odometerSchema }),
  (ctx, { id, values }) => trips.finishTrip(ctx, id, values.odometer),
);

export const cancelTrip = action("delivery.write", confirmable, (ctx, { id, confirmed }) =>
  trips.cancelTrip(ctx, id, confirmed),
);

export const registerVisit = action(
  null,
  z.object({ tripId: id, cargoId: id, values: visitSchema }),
  (ctx, { tripId, cargoId, values }) => trips.registerVisit(ctx, tripId, cargoId, values),
);

export const undoVisit = action(
  null,
  z.object({ tripId: id, cargoId: id, confirmed: z.boolean() }),
  (ctx, { tripId, cargoId, confirmed }) => trips.undoVisit(ctx, tripId, cargoId, confirmed),
);

/** Pedidos listos y traspasos en tránsito que se pueden agregar a un viaje. */
export async function findOrders(q: string, tripId?: string) {
  const ctx = await getContext();
  if (!ctx || !can(ctx.permissions, "delivery.write")) return [];
  return searchOrders(ctx, String(q).slice(0, 100), tripId && String(tripId));
}
