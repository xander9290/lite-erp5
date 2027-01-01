import "server-only";
import { randomUUID } from "node:crypto";
import type { Ctx } from "@/core/context";
import { addDays, dateText } from "@/core/dates";
import { db, type Tx } from "@/core/db";
import { ConfirmError, UserError } from "@/core/errors";
import { needsWaybill } from "@/core/fleet";
import { can, type Permission } from "@/core/permissions";
import { STATES } from "@/core/sat";
import type { Address } from "@/core/shipping";
import type { Prisma } from "@/generated/prisma/client";
import { driverMissing, vehicleMissing } from "@/modules/fleet";
import { pendingOf } from "@/modules/inventory";
import {
  buildWaybillCfdi,
  fileOf,
  stampWaybill,
  tooOld,
  waybillOf,
  type Cfdi,
  type Stamp,
  type Transfer,
} from "@/modules/invoicing";
import { orderGoods, pending } from "./goods";
import { ownTrip } from "./queries";
import { transferCargo } from "./transfers";

const product = { include: { unit: true } } satisfies Prisma.ProductDefaultArgs;

const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").trim().toLowerCase();
const stateKeys = new Map(Object.entries(STATES).map(([key, name]) => [plain(name), key]));
const stateKey = (state?: string | null) => stateKeys.get(plain(state ?? "")) ?? "";

/** Lo que el SAT pide de cada domicilio. */
const placeMissing = (state?: string | null, zip?: string | null) => [
  ...(stateKey(state) ? [] : ["estado"]),
  ...(zip && /^\d{5}$/.test(zip) ? [] : ["código postal"]),
];

const FOREIGN_TAX_ID = "XEXX010101000";

/** Si el viaje necesita Carta Porte, qué datos le faltan y lo que se timbraría. */
export async function tripWaybill(ctx: Ctx, id: string, tx: Tx = db) {
  const { companyId, permissions } = ctx;
  const t = await tx.trip.findFirst({
    where: { id, companyId },
    include: {
      company: true,
      vehicle: true,
      driver: true,
      stops: {
        orderBy: { position: "asc" },
        include: {
          sale: {
            include: {
              customer: true,
              warehouse: { include: { branch: true } },
              deliveryAddress: true,
              lines: { ...orderGoods, include: { ...orderGoods.include, product } },
            },
          },
          transfer: {
            include: { ...transferCargo, warehouse: { include: { branch: true } } },
          },
        },
      },
    },
  });
  if (!t) return null;

  const missing = new Map<string, { label: string; href: string | false; items: string[] }>();
  const check = (label: string, path: string, permission: Permission, items: string[]) => {
    if (items.length)
      missing.set(path, { label, href: can(permissions, permission) && path, items });
  };

  const { company, vehicle, driver, stops } = t;
  const needed = needsWaybill(t.federalRoad, vehicle.satConfig);
  check(`Empresa ${company.name}`, "/empresa", "company.write", [
    ...(company.taxId ? [] : ["RFC"]),
    ...(company.legalName ? [] : ["razón social"]),
    ...(company.taxRegime ? [] : ["régimen fiscal"]),
    ...(company.fiscalZip ? [] : ["código postal fiscal"]),
  ]);

  type B = { id: string; name: string; address: string; state: string | null; zip: string | null };
  const branch = (b: B) => {
    check(
      `Sucursal ${b.name}`,
      `/sucursales/${b.id}`,
      "company.write",
      placeMissing(b.state, b.zip),
    );
    return {
      taxId: company.taxId,
      name: company.legalName ?? "",
      street: b.address,
      reference: `Sucursal ${b.name}`,
      state: stateKey(b.state),
      zip: b.zip ?? "",
    };
  };
  const origins = new Map(
    stops.map((s) => (s.sale ?? s.transfer!).warehouse.branch).map((b) => [b.id, b]),
  );
  const [from] = origins.values();

  const goods: (Transfer["goods"][number] & { special: boolean })[] = [];
  const add = (
    p: Prisma.ProductGetPayload<typeof product>,
    quantity: Prisma.Decimal,
    stop: number,
  ) => {
    check(p.name, `/productos/${p.id}`, "product.read", [
      ...(p.satCode ? [] : ["clave SAT"]),
      ...(p.unit.satCode ? [] : [`clave SAT de la unidad ${p.unit.name}`]),
      ...(p.weightKg || needed === false ? [] : ["peso"]),
    ]);
    goods.push({
      productId: p.id,
      name: p.name,
      sku: p.sku,
      satCode: p.satCode ?? "",
      unitSatCode: p.unit.satCode ?? "",
      symbol: p.unit.symbol,
      quantity,
      weightKg: p.weightKg ?? quantity.times(0),
      maybeHazardous: p.maybeHazardous,
      special: p.specialCargo,
      stop,
    });
  };
  stops.forEach(({ sale, transfer }, i) => {
    if (sale) for (const l of pending(sale.lines)) add(l.product, l.left, i);
    else for (const m of pendingOf(transfer!.moves).values()) add(m.product, m.quantity, i);
  });

  let route: Transfer["route"];
  if (needed !== false) {
    check("Viaje", "", "delivery.read", [
      ...(t.departTime ? [] : ["hora de salida"]),
      ...(stops.every((s) => s.km) ? [] : ["kilómetros de cada entrega"]),
      ...(stops.every((s) => s.arrivalTime) ? [] : ["hora de llegada de cada entrega"]),
    ]);
    check(vehicle.name, `/vehiculos/${vehicle.id}`, "fleet.read", vehicleMissing(vehicle));
    check(driver.name, `/choferes/${driver.id}`, "fleet.read", driverMissing(driver));
    for (const b of origins.values()) branch(b);

    let day = dateText(t.date);
    let last = t.departTime ?? "";
    const at = (time: string) => {
      if (time < last) day = addDays(day, 1);
      last = time;
      return `${day}T${time}:00`;
    };
    const origin = { ...branch(from), at: at(last) };
    const destinations = stops.map(({ sale, transfer, km, arrivalTime }) => {
      const arrival = { at: at(arrivalTime ?? last), km: km! };
      if (!sale) return { ...branch(transfer!.toWarehouse!.branch), ...arrival };
      // Si a la copia de la venta le falta un dato, se toma de la dirección actual del cliente.
      const copy = sale.deliverTo as Address | null;
      const now = sale.deliveryAddress;
      const abroad = copy && plain(copy.country) !== "mexico";
      const state = copy?.state || now?.state;
      const zip = copy?.zip || now?.zip;
      const { taxId } = sale.customer;
      check(
        `Dirección de ${sale.customerName}`,
        `/contactos/clientes/${sale.customerId}`,
        "contact.read",
        abroad
          ? ["está fuera de México: no se timbra desde aquí"]
          : [
              ...placeMissing(state, zip),
              ...(taxId === FOREIGN_TAX_ID
                ? ["RFC mexicano: a extranjeros no se timbra aquí"]
                : []),
            ],
      );
      return {
        ...arrival,
        taxId,
        name: sale.customerName,
        street: copy?.street ?? "",
        reference: [copy?.neighborhood, copy?.city].filter(Boolean).join(", "),
        state: stateKey(state),
        zip: zip ?? "",
      };
    });
    if (!missing.size)
      route = {
        id: `CCC${randomUUID().slice(3)}`,
        origin,
        destinations,
        vehicle: {
          satConfig: vehicle.satConfig!,
          grossTons: vehicle.grossTons!,
          plates: vehicle.plates,
          year: vehicle.year!,
          permitType: vehicle.permitType!,
          permitNumber: vehicle.permitNumber,
          insurer: vehicle.insurer!,
          policyNumber: vehicle.policyNumber!,
        },
        driver: {
          name: driver.name,
          taxId: driver.taxId!,
          licenseNumber: driver.licenseNumber!,
        },
      };
  }

  return {
    needed,
    missing: [...missing.values()],
    /** Lleva un solo punto de salida. */
    origins: [...origins.values()].map((b) => b.name),
    /** Materiales peligrosos o medicamentos, que todavía no se timbran. */
    special: [...new Set(goods.filter((p) => p.special).map((p) => p.name))],
    transfer: { company, zip: from?.zip, goods, route } satisfies Transfer,
  };
}

/** Timbra el traslado del viaje: con Carta Porte si la necesita y sin ella si no. */
export function stampTrip(
  ctx: Ctx,
  { tripId, replacesId }: { tripId: string; replacesId: string | null },
  confirmed = false,
) {
  return stampWaybill(ctx, { tripId, replacesId }, async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM "Trip" WHERE "id" = ${tripId} FOR UPDATE`;
    const trip = await tx.trip.findFirst({ where: { id: tripId, companyId: ctx.companyId } });
    if (!trip) throw new UserError("El viaje no existe.");
    if (trip.status !== "DRAFT") throw new UserError("Este viaje ya no es un borrador.");
    const { needed, missing, origins, special, transfer } = (await tripWaybill(ctx, tripId, tx))!;
    if (needed === null)
      throw new UserError(
        trip.federalRoad
          ? "Falta la configuración del vehículo para saber si necesita Carta Porte."
          : "Falta decir si el viaje usa carretera federal.",
      );
    if (special.length)
      throw new UserError(
        `Todavía no se timbran viajes con material peligroso o medicamentos: ${special.join(", ")}.`,
      );
    if (origins.length > 1)
      throw new UserError(
        `Lleva mercancía de varias sucursales: ${origins.join(", ")}. Haz un viaje por cada una.`,
      );
    if (missing.length)
      throw new UserError(
        `Falta ${missing.map((m) => `${m.label}: ${m.items.join(", ")}`).join("; ")}.`,
      );
    if (!confirmed)
      throw new ConfirmError(
        needed
          ? "Se timbrará su Carta Porte con los datos guardados del viaje."
          : "Este viaje no necesita Carta Porte: se timbrará un traslado sin ella.",
      );
    return transfer;
  });
}

const WAYBILL = { kind: "WAYBILL" } as const;

/** Lo que dice un traslado, sin lo que cambia en cada envío. */
const content = ({ LugarExpedicion, Conceptos, ...cfdi }: Cfdi) => {
  const waybill = waybillOf(cfdi as Cfdi);
  return JSON.stringify([LugarExpedicion, Conceptos, waybill && { ...waybill, IdCCP: "" }]);
};

/** Si ampara el viaje como está ahora: dice lo mismo que se timbraría. */
export const isCurrent = (
  { status, payload }: { status: string; payload: string },
  { transfer }: { transfer: Transfer },
) =>
  status === "STAMPED" &&
  content(JSON.parse(payload) as Cfdi) ===
    content(buildWaybillCfdi(transfer, { folio: "-", issuedAt: "" }).cfdi);

/** Traslados de un viaje, del más reciente al primero. `now`, lo que se timbraría si aún no sale. */
export async function tripWaybills(
  { companyId }: Ctx,
  tripId: string,
  now?: { transfer: Transfer } | null,
) {
  const rows = await db.saleInvoice.findMany({
    where: { ...WAYBILL, companyId, tripId },
    include: { replaces: true, replacements: { where: { status: "STAMPED" } } },
    orderBy: { createdAt: "desc" },
  });
  return rows.map((i) => ({
    id: i.id,
    folio: i.folio,
    status: i.status,
    uuid: i.uuid,
    message: i.message,
    tooOld: i.status === "PENDING" && tooOld(i.sentAt),
    /** El viaje cambió después de timbrarlo: hay que sustituirlo. */
    outdated: !!now && i.status === "STAMPED" && !i.replacements.length && !isCurrent(i, now),
    isCurrent: !!now && isCurrent(i, now),
    test: i.environment === "test",
    hasXml: !!i.xml,
    hasReceipt: !!i.receipt,
    replaces: i.replaces?.folio,
    replacement: i.replacements[0]?.folio,
  }));
}
export type TripWaybill = Awaited<ReturnType<typeof tripWaybills>>[number];

/** Si el viaje necesita Carta Porte y ninguna timbrada lo ampara como está. */
export async function lacksWaybill(ctx: Ctx, tripId: string) {
  const now = await tripWaybill(ctx, tripId);
  return !!now?.needed && !(await tripWaybills(ctx, tripId, now)).some((w) => w.isCurrent);
}

export async function waybillFile(ctx: Ctx, id: string, receipt: boolean) {
  const found = await getWaybill(ctx, id);
  const content = receipt ? found?.receipt : found?.xml;
  return found && content ? fileOf(found.folio, content, receipt) : null;
}

/** Un traslado con lo que se envió. Lo ve la oficina o el chofer del viaje. */
export async function getWaybill(ctx: Ctx, id: string) {
  const i = await db.saleInvoice.findFirst({
    where: {
      ...WAYBILL,
      id,
      companyId: ctx.companyId,
      trip: { is: can(ctx.permissions, "delivery.read") ? {} : ownTrip(ctx) },
    },
    include: { trip: true },
  });
  if (!i) return null;
  const cfdi = JSON.parse(i.payload) as Cfdi;
  return {
    folio: i.folio,
    status: i.status,
    test: i.environment === "test",
    trip: { id: i.tripId!, folio: i.trip!.folio },
    uuid: i.uuid,
    xml: i.xml,
    receipt: i.receipt,
    stamp: i.stamp as Stamp,
    cfdi,
    waybill: waybillOf(cfdi),
  };
}
