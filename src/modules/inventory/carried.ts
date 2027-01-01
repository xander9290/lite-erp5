import type { Decimal } from "@/core/money";
import type { Prisma } from "@/generated/prisma/client";

const named = { select: { name: true } };

/** Los viajes que llevan o llevaron un traspaso, primero el último. */
export const carriedBy = {
  where: { NOT: { trip: { status: "CANCELLED" } } },
  orderBy: { trip: { createdAt: "desc" } },
  include: {
    trip: { include: { driver: named, vehicle: { select: { name: true, plates: true } } } },
  },
} satisfies Prisma.StockDocument$stopsArgs;

type Transfer<S> = {
  toWarehouseId: string | null;
  stops: S[];
  moves: { warehouseId: string; quantity: Decimal; createdAt: Date }[];
};
type Stop = { delivered: boolean | null; trip: { status: string; departedAt: Date | null } };

/** Si la sucursal recibió algo desde que salió el viaje. */
export const receivedSince = (d: Omit<Transfer<unknown>, "stops">, departed: Date | null) =>
  !!departed &&
  d.moves.some(
    (m) =>
      m.warehouseId === d.toWarehouseId && m.quantity.greaterThan(0) && m.createdAt >= departed,
  );

/** La parada de un viaje en ruta que todavía no registra qué pasó. */
export const onRoute = <S extends Stop>({ stops }: Transfer<S>) =>
  stops.find((s) => s.delivered === null && s.trip.status === "ON_ROUTE");

/** La entrega de un traspaso en tránsito que la sucursal todavía no recibe. */
export const unreceived = <S extends Stop>(d: Transfer<S>) =>
  d.stops.find((s) => s.delivered && !receivedSince(d, s.trip.departedAt));
