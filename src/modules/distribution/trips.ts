import "server-only";
import { audit } from "@/core/audit";
import type { Ctx } from "@/core/context";
import { dateText, showDate, today, utc } from "@/core/dates";
import { db, type Tx } from "@/core/db";
import { ConfirmError, UserError } from "@/core/errors";
import { uploadImage } from "@/core/cloudinary";
import { readyStage, STAGES } from "@/core/shipping";
import { documentFolio } from "@/core/sequence";
import { can } from "@/core/permissions";
import { Prisma } from "@/generated/prisma/client";
import { expiryState, raiseOdometer } from "@/modules/fleet";
import { isLive } from "@/modules/invoicing";
import { receivedSince } from "@/modules/inventory";
import { fullyReturned } from "@/modules/sales";
import { cargoId, imageId, ownTrip } from "./queries";
import type { TripInput, VisitInput } from "./schemas";
import { moveOrder, NOT_DELIVERED } from "./service";
import { assertTransfers, lockTransfers } from "./transfers";
import { isCurrent, tripWaybill } from "./waybill";

const km = (n: number) => `${n.toLocaleString("es-MX")} km`;

/** Quien edita Distribución lleva cualquier viaje; un chofer, solo los suyos. */
const isOffice = (ctx: Ctx) => can(ctx.permissions, "delivery.write");

async function lockTrip(tx: Tx, ctx: Ctx, id: string, status: "DRAFT" | "ON_ROUTE") {
  await tx.$queryRaw`SELECT 1 FROM "Trip" WHERE "id" = ${id} FOR UPDATE`;
  const trip = await tx.trip.findFirst({
    where: { id, companyId: ctx.companyId, ...(!isOffice(ctx) && ownTrip(ctx)) },
    include: {
      stops: {
        orderBy: { position: "asc" },
        include: {
          sale: { select: { id: true, folio: true, stage: true, pickSteps: true } },
          transfer: { select: { id: true, folio: true } },
        },
      },
      waybills: true,
    },
  });
  if (!trip) throw new UserError("El viaje no existe.");
  if (trip.status !== status)
    throw new UserError(
      status === "DRAFT" ? "Este viaje ya no es un borrador." : "Este viaje no está en ruta.",
    );
  return {
    ...trip,
    stops: trip.stops.map((s) => ({
      ...s,
      cargoId: cargoId(s),
      folio: (s.sale ?? s.transfer!).folio,
    })),
    sales: trip.stops.flatMap((s) => s.sale ?? []),
    transferIds: trip.stops.flatMap((s) => s.transferId ?? []),
  };
}

/** Anota en el historial del traspaso en qué va su entrega. */
const noteTransfer = (tx: Tx, ctx: Ctx, id: string, data: Prisma.InputJsonObject) =>
  audit(tx, ctx, "update", "stockDocument", id, data);

export function saveTrip(ctx: Ctx, id: string | null, input: TripInput) {
  const { companyId } = ctx;
  const { stops, ...fields } = input;
  const { vehicleId, driverId, date } = fields;
  const ids = stops.map((s) => s.cargoId);
  return db.$transaction(async (tx) => {
    const current = id ? await lockTrip(tx, ctx, id, "DRAFT") : null;
    const usable = (id: string, was?: string) => ({
      where: { id, companyId, ...(id !== was && { active: true }) },
    });
    if (!(await tx.vehicle.findFirst(usable(vehicleId, current?.vehicleId))))
      throw new UserError("El vehículo no existe o está archivado.");
    if (!(await tx.driver.findFirst(usable(driverId, current?.driverId))))
      throw new UserError("El chofer no existe o está archivado.");

    const orders = await tx.sale.findMany({
      where: { id: { in: ids }, companyId },
      include: {
        shippingMethod: true,
        stops: {
          where: { trip: { status: "DRAFT", ...(id && { NOT: { id } }) } },
          include: { trip: true },
        },
      },
    });
    const transfers = await lockTransfers(
      tx,
      ctx,
      ids.filter((id) => !orders.some((o) => o.id === id)),
    );
    if (orders.length + transfers.length !== ids.length)
      throw new UserError("Uno de los pedidos o traspasos no existe.");
    assertTransfers(transfers, id);
    for (const { folio, stage, pickSteps, shippingMethod, stops } of orders) {
      if (shippingMethod?.type !== "LOCAL" && shippingMethod?.type !== "FOREIGN")
        throw new UserError(`${folio} no se envía: el cliente lo recoge.`);
      if (stage !== readyStage(pickSteps))
        throw new UserError(
          `${folio} no está ${STAGES[readyStage(pickSteps)].toLowerCase()}. Quítalo del viaje.`,
        );
      if (stops[0]) throw new UserError(`${folio} ya está en el viaje ${stops[0].trip.folio}.`);
    }

    const data = { ...fields, date: utc(date) };
    const trip = id
      ? await tx.trip.update({ where: { id }, data })
      : await tx.trip.create({
          data: { ...data, companyId, folio: await documentFolio(tx, companyId, "trip", "VIA/") },
        });
    await tx.tripStop.deleteMany({ where: { tripId: trip.id } });
    await tx.tripStop.createMany({
      data: stops.map(({ cargoId: id, km, arrivalTime }, position) => ({
        companyId,
        tripId: trip.id,
        ...(transfers.some((t) => t.id === id) ? { transferId: id } : { saleId: id }),
        position,
        km,
        arrivalTime,
      })),
    });
    await audit(tx, ctx, id ? "update" : "create", "trip", trip.id, {
      folio: trip.folio,
      ...fields,
      stops: stops.map((s) =>
        [
          [...orders, ...transfers].find((c) => c.id === s.cargoId)!.folio,
          s.km && `${s.km} km`,
          s.arrivalTime,
        ]
          .filter(Boolean)
          .join(" · "),
      ),
    });
    return trip;
  });
}

/** Una Carta Porte que hace falta y no está: el chofer no sale y la oficina dice por qué. */
async function assertWaybill(
  tx: Tx,
  ctx: Ctx,
  { id, waybills }: Awaited<ReturnType<typeof lockTrip>>,
  reason: string,
) {
  const now = (await tripWaybill(ctx, id, tx))!;
  if (!now.needed || waybills.some((w) => isCurrent(w, now))) return false;
  const what = waybills.some((w) => w.status === "STAMPED")
    ? "El viaje cambió después de timbrar su Carta Porte y falta la que la sustituye."
    : "Falta la Carta Porte de este viaje.";
  if (!isOffice(ctx)) throw new UserError(`${what} Pide a la oficina que la timbre.`);
  if (!reason) throw new UserError(`${what} Tímbrala o escribe por qué sale sin ella.`);
  return true;
}

export function startTrip(
  ctx: Ctx,
  id: string,
  odometer: number,
  confirmed = false,
  /** Por qué sale sin la Carta Porte que necesita. */
  reason = "",
) {
  const { companyId } = ctx;
  return db.$transaction(async (tx) => {
    const trip = await lockTrip(tx, ctx, id, "DRAFT");
    const { vehicleId, driverId, sales, transferIds } = trip;
    // Dos viajes del mismo vehículo o chofer no deben salir a la vez.
    await tx.$queryRaw`SELECT 1 FROM "Vehicle" WHERE "id" = ${vehicleId} FOR UPDATE`;
    await tx.$queryRaw`SELECT 1 FROM "Driver" WHERE "id" = ${driverId} FOR UPDATE`;
    const vehicle = await tx.vehicle.findUniqueOrThrow({ where: { id: vehicleId } });
    const driver = await tx.driver.findUniqueOrThrow({ where: { id: driverId } });
    for (const { name, active } of [vehicle, driver])
      if (!active) throw new UserError(`${name} está archivado. Elige otro.`);
    const busy = await tx.trip.findFirst({
      where: { companyId, status: "ON_ROUTE", OR: [{ vehicleId }, { driverId }] },
    });
    if (busy)
      throw new UserError(
        `${busy.vehicleId === vehicleId ? vehicle.name : driver.name} sigue en ruta en el viaje ${busy.folio}. Registra primero su regreso.`,
      );
    // Pudieron cambiar desde que se armó el viaje.
    const returned = await fullyReturned(companyId);
    const gone = sales.filter(
      (s) => s.stage !== readyStage(s.pickSteps) || returned.includes(s.id),
    );
    if (gone.length)
      throw new UserError(
        `Ya no están por entregarse: ${gone.map((s) => s.folio).join(", ")}. Quítalos del viaje.`,
      );
    assertTransfers(await lockTransfers(tx, ctx, transferIds), id);

    const withoutWaybill = await assertWaybill(tx, ctx, trip, reason);
    const warnings: string[] = [];
    const expired = (date: Date | null, what: string) => {
      if (date && expiryState(dateText(date), today()) === "expired")
        warnings.push(`${what} venció el ${showDate(dateText(date))}.`);
    };
    expired(driver.licenseExpiresAt, `La licencia de ${driver.name}`);
    expired(vehicle.policyExpiresAt, `La póliza de ${vehicle.name}`);
    // Un chofer no se autoriza a sí mismo a salir con papeles vencidos.
    if (warnings.length && !isOffice(ctx))
      throw new UserError(`${warnings.join(" ")} Pide a la oficina que registre la salida.`);
    if (vehicle.odometer !== null && odometer < vehicle.odometer)
      warnings.push(`El último kilometraje de ${vehicle.name} es mayor: ${km(vehicle.odometer)}.`);
    if (warnings.length && !confirmed) throw new ConfirmError(warnings.join(" "));

    for (const sale of sales)
      await moveOrder(tx, ctx, sale.id, readyStage(sale.pickSteps), "ON_ROUTE", {});
    for (const transfer of transferIds)
      await noteTransfer(tx, ctx, transfer, { stage: "ON_ROUTE" });
    await tx.trip.update({
      where: { id },
      data: { status: "ON_ROUTE", departedAt: new Date(), departOdometer: odometer },
    });
    await audit(tx, ctx, "update", "trip", id, {
      tripStatus: "ON_ROUTE",
      departOdometer: odometer,
      ...(warnings.length && { accepted: warnings }),
      ...(withoutWaybill && { withoutWaybill: reason }),
    });
  });
}

/** Para una salida registrada por error, mientras no haya entregas. */
export function undoStart(ctx: Ctx, id: string, confirmed = false) {
  return db.$transaction(async (tx) => {
    const { stops, sales, transferIds } = await lockTrip(tx, ctx, id, "ON_ROUTE");
    if (stops.some((s) => s.delivered !== null))
      throw new UserError("Este viaje ya tiene entregas registradas. Deshazlas primero.");
    if (!confirmed)
      throw new ConfirmError(
        "El viaje volverá a borrador y lo que lleva quedará listo para salir.",
      );
    for (const sale of sales)
      await moveOrder(tx, ctx, sale.id, "ON_ROUTE", readyStage(sale.pickSteps), {});
    for (const transfer of transferIds) await noteTransfer(tx, ctx, transfer, { stage: null });
    await tx.trip.update({
      where: { id },
      data: { status: "DRAFT", departedAt: null, departOdometer: null },
    });
    await audit(tx, ctx, "update", "trip", id, { tripStatus: "DRAFT", departOdometer: null });
  });
}

const findStop = async (tx: Tx, ctx: Ctx, tripId: string, cargoId: string) => {
  const { stops, departedAt } = await lockTrip(tx, ctx, tripId, "ON_ROUTE");
  const stop = stops.find((s) => s.cargoId === cargoId);
  if (!stop) throw new UserError("Esa entrega no va en este viaje.");
  const [transfer] = await lockTransfers(tx, ctx, stop.transferId ? [stop.transferId] : []);
  return {
    ...stop,
    transfer,
    /** Solo en traspasos: la sucursal ya le dio entrada. */
    received: !!transfer && receivedSince(transfer, departedAt),
  };
};

/** `cargoId` es el pedido o el traspaso. */
export async function registerVisit(ctx: Ctx, tripId: string, cargoId: string, input: VisitInput) {
  const { receivedBy, reason, deliveryNotes, photo, location } = input;
  const delivered = input.result === "DELIVERED";
  const signature = delivered ? input.signature : "";
  // Primero se revisa que le toque y luego se suben, fuera de la transacción para no detenerla.
  if (photo || signature) {
    const { id, delivered: done } = await db.$transaction((tx) =>
      findStop(tx, ctx, tripId, cargoId),
    );
    if (done !== null) throw new UserError("Esa entrega ya está registrada. Recarga la página.");
    await Promise.all([
      photo && uploadImage(imageId(ctx, id, "foto"), photo),
      signature && uploadImage(imageId(ctx, id, "firma"), signature),
    ]);
  }
  const evidence = [photo && "foto", signature && "firma", location && "ubicación"]
    .filter(Boolean)
    .join(", ");
  const extra = evidence ? { evidence } : {};
  return db.$transaction(async (tx) => {
    const stop = await findStop(tx, ctx, tripId, cargoId);
    const visitedAt = new Date();
    if (!stop.sale) {
      if (stop.delivered !== null)
        throw new UserError("Esa entrega ya está registrada. Recarga la página.");
      if (!delivered && stop.received)
        throw new UserError("La sucursal ya lo recibió: regístralo como entregado.");
      await noteTransfer(tx, ctx, cargoId, {
        ...(delivered
          ? { stage: "DELIVERED", receivedBy, deliveryNotes }
          : { stage: null, failed: reason }),
        ...extra,
      });
    } else if (delivered)
      await moveOrder(
        tx,
        ctx,
        cargoId,
        "ON_ROUTE",
        "DELIVERED",
        { deliveredAt: visitedAt, deliveredById: ctx.userId },
        { receivedBy, deliveryNotes },
        extra,
      );
    // Vuelve a quedar listo, para otro viaje.
    else {
      const ready = readyStage(stop.sale.pickSteps);
      await moveOrder(tx, ctx, cargoId, "ON_ROUTE", ready, {}, {}, { reason, ...extra });
    }
    await tx.tripStop.update({
      where: { id: stop.id },
      data: {
        delivered,
        visitedAt,
        ...(delivered ? { receivedBy } : { reason }),
        ...(delivered && !stop.sale && { notes: deliveryNotes }),
        photo: !!photo,
        signature: !!signature,
        location: location ?? Prisma.DbNull,
      },
    });
  });
}

export function undoVisit(ctx: Ctx, tripId: string, cargoId: string, confirmed = false) {
  return db.$transaction(async (tx) => {
    const stop = await findStop(tx, ctx, tripId, cargoId);
    const { sale, saleId, transfer, transferId, received, folio } = stop;
    if (stop.delivered === null) throw new UserError("Esa entrega todavía no tiene registro.");
    if (stop.delivered && received)
      throw new UserError(`${folio} ya lo recibió la sucursal: su entrega no se deshace.`);
    if (transfer && !received && transfer.status !== "SENT")
      throw new UserError(`${folio} ya no está en tránsito.`);
    const other = await tx.tripStop.findFirst({
      where: {
        ...(sale ? { saleId } : { transferId }),
        NOT: { tripId },
        OR: [{ trip: { status: "DRAFT" } }, { delivered: null, trip: { status: "ON_ROUTE" } }],
      },
      include: { trip: true },
    });
    if (other)
      throw new UserError(`${folio} ya está en el viaje ${other.trip.folio}. Quítalo de ahí.`);
    if (!confirmed) throw new ConfirmError(`${folio} volverá a quedar en ruta.`);
    if (!sale)
      await noteTransfer(tx, ctx, cargoId, {
        stage: "ON_ROUTE",
        receivedBy: null,
        deliveryNotes: null,
        failed: null,
      });
    else if (stop.delivered)
      await moveOrder(tx, ctx, cargoId, "DELIVERED", "ON_ROUTE", ...NOT_DELIVERED);
    else await moveOrder(tx, ctx, cargoId, readyStage(sale.pickSteps), "ON_ROUTE", {});
    await tx.tripStop.update({
      where: { id: stop.id },
      data: {
        delivered: null,
        visitedAt: null,
        receivedBy: null,
        notes: null,
        reason: null,
        photo: false,
        signature: false,
        location: Prisma.DbNull,
      },
    });
  });
}

export function finishTrip(ctx: Ctx, id: string, odometer: number) {
  return db.$transaction(async (tx) => {
    const trip = await lockTrip(tx, ctx, id, "ON_ROUTE");
    const pending = trip.stops.filter((s) => s.delivered === null);
    if (pending.length)
      throw new UserError(
        `Falta registrar qué pasó con ${pending.map((s) => s.folio).join(", ")}.`,
      );
    if (odometer < trip.departOdometer!)
      throw new UserError(`Salió con ${km(trip.departOdometer!)}: el regreso no puede ser menor.`);
    await tx.trip.update({
      where: { id },
      data: { status: "DONE", returnedAt: new Date(), returnOdometer: odometer },
    });
    await audit(tx, ctx, "update", "trip", id, { tripStatus: "DONE", returnOdometer: odometer });
    await raiseOdometer(tx, ctx, trip.vehicleId, odometer);
  });
}

export function cancelTrip(ctx: Ctx, id: string, confirmed = false) {
  return db.$transaction(async (tx) => {
    const { folio, waybills } = await lockTrip(tx, ctx, id, "DRAFT");
    const live = waybills.find(isLive);
    if (live)
      throw new UserError(
        live.status === "STAMPED"
          ? `Cancela primero ${live.folio} ante el SAT.`
          : `Espera a saber qué pasó con ${live.folio}.`,
      );
    if (!confirmed)
      throw new ConfirmError(`Se cancelará ${folio}; lo que lleva queda listo para otro viaje.`);
    await tx.trip.update({ where: { id }, data: { status: "CANCELLED" } });
    await audit(tx, ctx, "update", "trip", id, { status: "CANCELLED" });
  });
}
