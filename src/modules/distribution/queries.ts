import "server-only";
import { listedBranch, openedBranch, seesBranch } from "@/core/branch";
import type { Ctx } from "@/core/context";
import { dateLabel, dateText, formatDateTime } from "@/core/dates";
import { db } from "@/core/db";
import { contains, inDates, pageArgs, sortBy, type ListParams } from "@/core/list";
import { readImage } from "@/core/cloudinary";
import { can } from "@/core/permissions";
import { formatPhone } from "@/core/phone";
import { addressText, SHIPPING_TYPES, type Address } from "@/core/shipping";
import { formatMoney } from "@/core/money";
import type { Prisma } from "@/generated/prisma/client";
import { byCode, pendingOf, pickPlan } from "@/modules/inventory";
import { billing, fullyReturned, invoiceState } from "@/modules/sales";
import { orderGoods, pending, type OrderLine } from "./goods";
import type { TripValues, VisitInput } from "./schemas";
import { transferCargo, transferProblem, type TransferCargo } from "./transfers";

const matches = (q: string) => ({
  OR: [{ folio: contains(q) }, { customerName: contains(q) }, { customer: { name: contains(q) } }],
});

const transferMatches = (q: string) => ({
  OR: [
    { folio: contains(q) },
    { toWarehouse: { OR: [{ name: contains(q) }, { branch: { name: contains(q) } }] } },
  ],
});

/** El pedido o el traspaso de una parada. */
export const cargoId = (s: { saleId: string | null; transferId: string | null }) =>
  s.saleId ?? s.transferId!;

const kept = (lines: OrderLine[]) =>
  pending(lines).map((l) => ({
    id: l.id,
    productId: l.productId,
    name: l.name,
    sku: l.sku,
    lotCode: l.lotCode,
    symbol: l.symbol,
    decimals: l.product.unit.allowsDecimals,
    left: l.left,
    quantity: `${l.left.toFixed()} ${l.symbol}`,
  }));

export async function listOrders(ctx: Ctx, params: ListParams) {
  const { companyId } = ctx;
  const { q, filters } = params;
  const returned = await fullyReturned(companyId);
  // Lo devuelto por completo ya no hay que surtirlo ni entregarlo.
  const open = { id: { notIn: returned } };
  const pending = !filters.etapa;
  const where = {
    companyId,
    status: "CONFIRMED" as const,
    warehouse: listedBranch(ctx, filters.sucursal),
    ...({
      "por-surtir": { stage: "TO_PICK" as const, ...open },
      surtidos: { stage: "PICKED" as const, ...open },
      revisados: { stage: "CHECKED" as const, ...open },
      "en-ruta": { stage: "ON_ROUTE" as const },
      entregados: { stage: "DELIVERED" as const },
      todos: {},
    }[filters.etapa] ?? {
      OR: [
        { stage: { in: ["TO_PICK" as const, "PICKED" as const, "CHECKED" as const] }, ...open },
        { stage: "ON_ROUTE" as const },
      ],
    }),
    ...(filters.envio && { shippingMethodId: filters.envio }),
    date: inDates(params),
    ...(q && { AND: matches(q) }),
  };
  const [rows, total] = await Promise.all([
    db.sale.findMany({
      where,
      include: { shippingMethod: true, warehouse: true, ...billing },
      orderBy: sortBy<Prisma.SaleOrderByWithRelationInput>(
        params,
        {
          folio: (folio) => ({ folio }),
          fecha: (date) => ({ date }),
          cliente: (customerName) => ({ customerName }),
          distribucion: (name) => ({ shippingMethod: { name } }),
          almacen: (name) => ({ warehouse: { name } }),
          etapa: (stage) => ({ stage }),
        },
        // Lo pendiente, primero lo que lleva más tiempo esperando.
        [{ confirmedAt: pending ? "asc" : "desc" }, { id: "asc" }],
      ),
      ...pageArgs(params),
    }),
    db.sale.count({ where }),
  ]);
  return {
    rows: rows.map((s) => ({
      id: s.id,
      folio: s.folio,
      date: dateLabel(s.date),
      customer: s.customerName,
      shipping: s.shippingMethod?.name,
      deliverTo: s.deliverTo && addressText(s.deliverTo as Address),
      warehouse: s.warehouse.name,
      stage: s.stage!,
      invoice: invoiceState(s, returned.includes(s.id)),
    })),
    total,
  };
}

/** Todas las formas de envío, también las archivadas: aún puede haber pedidos con ellas. */
export const shippingFilter = async ({ companyId }: Ctx) =>
  (await db.shippingMethod.findMany({ where: { companyId }, orderBy: { name: "asc" } })).map(
    (m) => ({ value: m.id, label: m.name }),
  );

/** El pedido para surtirlo y entregarlo, sin precios. */
export async function getOrder(ctx: Ctx, id: string) {
  const { companyId } = ctx;
  const name = { select: { name: true } };
  const s = await db.sale.findFirst({
    where: { id, companyId, NOT: { stage: null }, warehouse: openedBranch(ctx) },
    include: {
      company: true,
      warehouse: true,
      shippingMethod: true,
      pickedBy: name,
      checkedBy: name,
      deliveredBy: name,
      stops: {
        where: { NOT: { trip: { status: "CANCELLED" } } },
        orderBy: { trip: { createdAt: "asc" } },
        include: { trip: { select: { id: true, folio: true, status: true } } },
      },
      lines: orderGoods,
    },
  });
  if (!s) return null;
  const lines = kept(s.lines);
  const toPick = s.stage === "TO_PICK";
  const plan =
    toPick || s.stockDocumentId
      ? await pickPlan(
          ctx,
          s.warehouseId,
          lines.map((l) => ({ ...l, quantity: l.left })),
          toPick ? undefined : s.stockDocumentId!,
        )
      : null;
  const done = (at: Date | null, by: { name: string } | null) =>
    at && [formatDateTime(at), by?.name].filter(Boolean).join(" · ");
  return {
    id: s.id,
    folio: s.folio,
    company: { name: s.company.name, taxId: s.company.taxId },
    date: dateLabel(s.date),
    customer: s.customerName,
    warehouse: s.warehouse.name,
    shipping: s.shippingMethod?.name,
    deliverTo: s.deliverTo && addressText(s.deliverTo as Address),
    notes: s.notes,
    stage: s.stage!,
    pickSteps: s.pickSteps,
    /** Falso si se entregó al confirmar: en una etapa o sin mercancía. */
    needsPicking: s.stage !== "DELIVERED" || !!s.pickedAt,
    picked: done(s.pickedAt, s.pickedBy),
    checked: done(s.checkedAt, s.checkedBy),
    delivered: done(s.deliveredAt, s.deliveredBy),
    receivedBy: s.receivedBy,
    deliveryNotes: s.deliveryNotes,
    /** Si se lleva con el cliente; si no, él lo recoge. */
    logistic: !!s.shippingMethod && SHIPPING_TYPES[s.shippingMethod.type].logistic,
    trips: s.stops.map((t) => ({
      ...t.trip,
      evidence: evidence(t),
      failed: t.delivered === false ? [t.reason, t.visitedAt && formatDateTime(t.visitedAt)] : null,
    })),
    warehouseId: s.warehouseId,
    usesLocations: !!plan,
    /** Una fila por ubicación de donde se toma cada línea, o de donde se tomó. */
    lines: lines
      .flatMap(({ left, ...l }, i) =>
        (plan?.[i] ?? [{ locationId: null, code: "", quantity: left }]).map((p) => ({
          ...l,
          locationId: p.locationId ?? "",
          location: p.code,
          amount: p.quantity.toFixed(),
          quantity: `${p.quantity.toFixed()} ${l.symbol}`,
        })),
      )
      // En el orden en que se recorre el almacén; lo que no tiene ubicación, al final.
      .sort((a, b) => byCode(a.location || "\uffff", b.location || "\uffff")),
  };
}

/** Lo que el chofer capturó al entregar; `null` si nada. */
const evidence = (s: Prisma.TripStopGetPayload<object>) =>
  s.photo || s.signature || s.location
    ? {
        id: s.id,
        photo: s.photo,
        signature: s.signature,
        location: s.location as VisitInput["location"],
      }
    : null;
export type EvidenceOf = NonNullable<ReturnType<typeof evidence>>;

const orderLabel = (s: { folio: string; customerName: string; deliverTo: Prisma.JsonValue }) =>
  [s.folio, s.customerName, s.deliverTo && addressText(s.deliverTo as Address)]
    .filter(Boolean)
    .join(" · ");

/** A dónde va un traspaso. */
const destination = ({ toWarehouse }: TransferCargo) =>
  `${toWarehouse!.name} · ${toWarehouse!.branch.name}`;

const transferLabel = (d: TransferCargo) => `${d.folio} · Traspaso a ${destination(d)}`;

/**
 * Lo que puede subir a un viaje y no está en otro, primero lo que lleva más tiempo: traspasos en
 * tránsito y pedidos listos para enviar.
 */
export async function searchOrders({ companyId }: Ctx, q: string, tripId?: string) {
  const transfers = await db.stockDocument.findMany({
    where: { companyId, status: "SENT", AND: transferMatches(q) },
    include: transferCargo,
    orderBy: [{ confirmedAt: "asc" }, { id: "asc" }],
  });
  const rows = await db.sale.findMany({
    where: {
      companyId,
      OR: [{ stage: "PICKED", pickSteps: 3 }, { stage: "CHECKED" }],
      id: { notIn: await fullyReturned(companyId) },
      shippingMethod: { type: { in: ["LOCAL", "FOREIGN"] } },
      stops: { none: { trip: { status: "DRAFT" }, ...(tripId && { NOT: { tripId } }) } },
      AND: matches(q),
    },
    orderBy: [{ confirmedAt: "asc" }, { id: "asc" }],
    take: 20,
  });
  return [
    ...transfers
      .filter((d) => !transferProblem(d, tripId))
      .slice(0, 20)
      .map((d) => ({ value: d.id, label: transferLabel(d) })),
    ...rows.map((s) => ({ value: s.id, label: orderLabel(s) })),
  ];
}

const time = (at: Date | null) => at && formatDateTime(at);
const named = { select: { name: true } };

/** Hora de la última entrega de un viaje. */
const lastDelivery = (stops: { delivered: boolean | null; visitedAt: Date | null }[]) =>
  time(
    stops
      .filter((s) => s.delivered)
      .map((s) => s.visitedAt!)
      .sort((a, b) => +a - +b)
      .at(-1) ?? null,
  );

const distance = (t: { departOdometer: number | null; returnOdometer: number | null }) =>
  t.departOdometer === null || t.returnOdometer === null
    ? null
    : `${(t.returnOdometer - t.departOdometer).toLocaleString("es-MX")} km`;

export async function listTrips({ companyId }: Ctx, params: ListParams) {
  const { q, filters } = params;
  const statuses = {
    borrador: "DRAFT",
    "en-ruta": "ON_ROUTE",
    terminado: "DONE",
    cancelado: "CANCELLED",
  } as const;
  const where = {
    companyId,
    date: inDates(params),
    ...(Object.hasOwn(statuses, filters.estado) && {
      status: statuses[filters.estado as keyof typeof statuses],
    }),
    ...(filters.chofer && { driverId: filters.chofer }),
    ...(filters.vehiculo && { vehicleId: filters.vehiculo }),
    ...(q && {
      OR: [
        { folio: contains(q) },
        { driver: { name: contains(q) } },
        { vehicle: { name: contains(q) } },
        { stops: { some: { OR: [{ sale: matches(q) }, { transfer: transferMatches(q) }] } } },
      ],
    }),
  };
  const [rows, total] = await Promise.all([
    db.trip.findMany({
      where,
      include: { vehicle: named, driver: named, stops: true },
      orderBy: sortBy<Prisma.TripOrderByWithRelationInput>(
        params,
        {
          folio: (folio) => ({ folio }),
          fecha: (date) => ({ date }),
          chofer: (name) => ({ driver: { name } }),
          vehiculo: (name) => ({ vehicle: { name } }),
          salida: (sort) => ({ departedAt: { sort, nulls: "last" } }),
        },
        [{ date: "desc" }, { createdAt: "desc" }],
      ),
      ...pageArgs(params),
    }),
    db.trip.count({ where }),
  ]);
  return {
    rows: rows.map((t) => ({
      id: t.id,
      folio: t.folio,
      status: t.status,
      date: dateLabel(t.date),
      driver: t.driver.name,
      vehicle: t.vehicle.name,
      departed: time(t.departedAt),
      delivered: `${t.stops.filter((s) => s.delivered).length} de ${t.stops.length}`,
      last: lastDelivery(t.stops),
      returned: time(t.returnedAt),
      distance: distance(t),
    })),
    total,
  };
}

/** Los viajes de quien usa el sistema, si es un chofer con permiso de registrarlos. */
export const ownTrip = ({ userId, permissions }: Ctx) =>
  can(permissions, "delivery.drive")
    ? { driver: { membership: { userId } } }
    : { id: { in: [] as string[] } };

/** Para el chofer: lo que tiene por hacer y sus últimos viajes. */
export async function listMyTrips(ctx: Ctx) {
  const find = (where: Prisma.TripWhereInput, args: Prisma.TripFindManyArgs = {}) =>
    db.trip.findMany({
      ...args,
      where: { companyId: ctx.companyId, AND: [ownTrip(ctx), where] },
      include: { vehicle: named, stops: true },
    });
  const [pending, done] = await Promise.all([
    find(
      { status: { in: ["DRAFT", "ON_ROUTE"] } },
      { orderBy: [{ status: "desc" }, { date: "asc" }, { createdAt: "asc" }] },
    ),
    find({ status: "DONE" }, { orderBy: { returnedAt: "desc" }, take: 10 }),
  ]);
  return [...pending, ...done].map((t) => ({
    id: t.id,
    folio: t.folio,
    status: t.status,
    date: dateLabel(t.date),
    vehicle: t.vehicle.name,
    orders: t.stops.length,
    delivered: t.stops.filter((s) => s.delivered).length,
  }));
}

/** Un traspaso visto desde el viaje que salió en `departed`; vacío si aún no sale. */
function transferStop(ctx: Ctx, d: TransferCargo, departed: Date | null) {
  // Lo que subió: lo enviado menos lo que ya se había recibido antes de salir.
  const loaded = d.moves.filter(
    (m) => m.quantity.isNegative() || !departed || m.createdAt < departed,
  );
  const canOpen =
    can(ctx.permissions, "stock.read") &&
    [d.warehouse, d.toWarehouse!].some((w) => seesBranch(ctx, w.branchId));
  return {
    isTransfer: true,
    folio: d.folio,
    href: canOpen && `/movimientos/${d.id}`,
    customer: destination(d),
    deliverTo: d.toWarehouse!.branch.address,
    phone: null,
    tel: null,
    notes: d.reason,
    goods: [...pendingOf(loaded)].map(([id, m]) => ({
      id,
      name: m.product.name,
      lotCode: m.lot?.code ?? null,
      quantity: `${m.quantity.toFixed()} ${m.product.unit.symbol}`,
    })),
    owed: "",
  };
}

/** Con `mine`, solo si es de quien usa el sistema. */
export async function getTrip(ctx: Ctx, id: string, mine = false) {
  const t = await db.trip.findFirst({
    where: { companyId: ctx.companyId, AND: [{ id }, mine ? ownTrip(ctx) : {}] },
    include: {
      company: true,
      vehicle: true,
      driver: true,
      stops: {
        orderBy: { position: "asc" },
        include: {
          sale: {
            include: {
              warehouse: true,
              customer: { include: { people: { orderBy: { position: "asc" } } } },
              lines: orderGoods,
            },
          },
          transfer: { include: transferCargo },
        },
      },
    },
  });
  if (!t) return null;
  const values: TripValues = {
    vehicleId: t.vehicleId,
    driverId: t.driverId,
    date: dateText(t.date),
    notes: t.notes,
    departTime: t.departTime ?? "",
    federalRoad: t.federalRoad ?? "",
    stops: t.stops.map((s) => ({
      cargoId: cargoId(s),
      cargoLabel: s.sale ? orderLabel(s.sale) : transferLabel(s.transfer!),
      km: s.km?.toString() ?? "",
      arrivalTime: s.arrivalTime ?? "",
    })),
  };
  return {
    folio: t.folio,
    status: t.status,
    company: { name: t.company.name, taxId: t.company.taxId },
    values,
    date: dateLabel(t.date),
    vehicle: `${t.vehicle.name} · ${t.vehicle.plates}`,
    /** El que se propone al salir. */
    odometer: t.vehicle.odometer,
    driver: t.driver.name,
    departed: time(t.departedAt),
    departOdometer: t.departOdometer,
    returned: time(t.returnedAt),
    returnOdometer: t.returnOdometer,
    distance: distance(t),
    last: lastDelivery(t.stops),
    stops: t.stops.map(({ sale, transfer, ...s }) => {
      const visit = {
        cargoId: cargoId(s),
        delivered: s.delivered,
        km: s.km && `${s.km} km`,
        arrivalTime: s.arrivalTime,
        visited: time(s.visitedAt),
        detail: s.delivered ? [s.receivedBy, s.notes].filter(Boolean).join(" · ") : s.reason,
        evidence: evidence(s),
      };
      if (!sale) return { ...visit, ...transferStop(ctx, transfer!, t.departedAt) };
      const { phone, people } = sale.customer;
      const contact = people.find((p) => p.phone);
      return {
        ...visit,
        isTransfer: false,
        folio: sale.folio,
        /** El viaje es de toda la empresa; el pedido, de su sucursal. */
        href: seesBranch(ctx, sale.warehouse.branchId) && `/pedidos/${sale.id}`,
        customer: sale.customerName,
        deliverTo: sale.deliverTo && addressText(sale.deliverTo as Address),
        phone: phone
          ? formatPhone(phone)
          : contact && `${contact.name}, ${formatPhone(contact.phone!)}`,
        /** Para marcarlo desde el celular. */
        tel: phone ?? contact?.phone,
        notes: sale.notes,
        goods: kept(sale.lines),
        /** Lo que debe de esta venta, y hasta cuándo si es a crédito. */
        owed: sale.balance.greaterThan(0)
          ? [
              formatMoney(sale.balance),
              sale.dueDate && sale.dueDate > sale.date && `vence ${dateLabel(sale.dueDate)}`,
            ]
              .filter(Boolean)
              .join(" · ")
          : "",
      };
    }),
  };
}

/** Dónde se guarda en Cloudinary la imagen de una entrega. */
export const imageId = ({ companyId }: Ctx, stopId: string, kind: "foto" | "firma") =>
  `lite-erp5/${companyId}/${stopId}/${kind}`;

/** Foto o firma de una entrega, para la oficina o el chofer que la hizo. */
export async function readEvidence(ctx: Ctx, stopId: string, kind: "foto" | "firma") {
  const stop = await db.tripStop.findFirst({
    where: {
      id: stopId,
      companyId: ctx.companyId,
      ...(kind === "foto" ? { photo: true } : { signature: true }),
      ...(!can(ctx.permissions, "delivery.read") && { trip: ownTrip(ctx) }),
    },
  });
  return stop && readImage(imageId(ctx, stopId, kind), kind === "foto" ? "jpg" : "png");
}

/** Bitácora: cada pedido que llevó un chofer y qué pasó con él. */
export async function listVisits({ companyId }: Ctx, params: ListParams) {
  const { q, filters } = params;
  const where = {
    companyId,
    trip: {
      status: { in: ["ON_ROUTE" as const, "DONE" as const] },
      date: inDates(params),
      ...(filters.chofer && { driverId: filters.chofer }),
    },
    ...({
      entregados: { delivered: true },
      "no-entregados": { delivered: false },
      pendientes: { delivered: null },
    }[filters.resultado] ?? {}),
    ...(q && {
      OR: [
        { sale: matches(q) },
        { transfer: transferMatches(q) },
        { trip: { folio: contains(q) } },
      ],
    }),
  };
  const [rows, total] = await Promise.all([
    db.tripStop.findMany({
      where,
      include: {
        sale: true,
        transfer: { include: transferCargo },
        trip: { include: { driver: named, vehicle: named } },
      },
      // Cada viaje junto, en el orden en que se hicieron las entregas.
      orderBy: [
        { trip: { departedAt: "desc" } },
        { tripId: "asc" },
        { visitedAt: { sort: "asc", nulls: "last" } },
        { position: "asc" },
      ],
      ...pageArgs(params),
    }),
    db.tripStop.count({ where }),
  ]);
  return {
    rows: rows.map(({ trip, sale, transfer, ...s }) => ({
      id: s.id,
      tripId: trip.id,
      driver: trip.driver.name,
      vehicle: trip.vehicle.name,
      trip: trip.folio,
      departed: time(trip.departedAt),
      order: (sale ?? transfer!).folio,
      customer: sale ? sale.customerName : destination(transfer!),
      delivered: s.delivered,
      visited: time(s.visitedAt),
      detail: s.delivered ? s.receivedBy : s.reason,
    })),
    total,
  };
}
