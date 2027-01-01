import "server-only";
import type { Ctx } from "@/core/context";
import { db } from "@/core/db";
import { needsWaybill } from "@/core/fleet";
import { can, type Permission } from "@/core/permissions";
import { STATES } from "@/core/sat";
import type { Address } from "@/core/shipping";
import type { Prisma } from "@/generated/prisma/client";
import { driverMissing, vehicleMissing } from "@/modules/fleet";
import { pendingOf } from "@/modules/inventory";
import { orderGoods, pending } from "./goods";
import { transferCargo } from "./transfers";

const product = { include: { unit: true } } satisfies Prisma.ProductDefaultArgs;

const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").trim().toLowerCase();
const states = new Set(Object.values(STATES).map(plain));

/** Lo que el SAT pide de cada domicilio. */
const placeMissing = (state?: string | null, zip?: string | null) => [
  ...(state && states.has(plain(state)) ? [] : ["estado"]),
  ...(zip && /^\d{5}$/.test(zip) ? [] : ["código postal"]),
];

/** Si el viaje necesita Carta Porte y qué datos le faltan. */
export async function tripWaybill(ctx: Ctx, id: string) {
  const { companyId, permissions } = ctx;
  const t = await db.trip.findFirst({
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
  check("Viaje", "", "delivery.read", [
    ...(t.departTime ? [] : ["hora de salida"]),
    ...(stops.every((s) => s.km) ? [] : ["kilómetros de cada entrega"]),
    ...(stops.every((s) => s.arrivalTime) ? [] : ["hora de llegada de cada entrega"]),
  ]);
  check(`Empresa ${company.name}`, "/empresa", "company.write", [
    ...(company.taxId ? [] : ["RFC"]),
    ...(company.legalName ? [] : ["razón social"]),
    ...(company.taxRegime ? [] : ["régimen fiscal"]),
    ...(company.fiscalZip ? [] : ["código postal fiscal"]),
  ]);
  check(vehicle.name, `/vehiculos/${vehicle.id}`, "fleet.read", vehicleMissing(vehicle));
  check(driver.name, `/choferes/${driver.id}`, "fleet.read", driverMissing(driver));

  const branch = (b: { id: string; name: string; state: string | null; zip: string | null }) =>
    check(
      `Sucursal ${b.name}`,
      `/sucursales/${b.id}`,
      "company.write",
      placeMissing(b.state, b.zip),
    );
  const origins = new Map(
    stops.map((s) => (s.sale ?? s.transfer!).warehouse.branch).map((b) => [b.id, b]),
  );
  for (const b of origins.values()) branch(b);

  const goods: Prisma.ProductGetPayload<typeof product>[] = [];
  for (const { sale, transfer } of stops) {
    if (!sale) {
      branch(transfer!.toWarehouse!.branch);
      goods.push(...[...pendingOf(transfer!.moves).values()].map((m) => m.product));
      continue;
    }
    goods.push(...pending(sale.lines).map((l) => l.product));
    // Si a la copia de la venta le falta un dato, se toma de la dirección actual del cliente.
    const copy = sale.deliverTo as Address | null;
    const now = sale.deliveryAddress;
    const abroad = copy && plain(copy.country) !== "mexico";
    check(
      `Dirección de ${sale.customerName}`,
      `/contactos/clientes/${sale.customerId}`,
      "contact.read",
      abroad
        ? ["está fuera de México: no se timbra desde aquí"]
        : placeMissing(copy?.state || now?.state, copy?.zip || now?.zip),
    );
  }
  for (const p of goods)
    check(p.name, `/productos/${p.id}`, "product.read", [
      ...(p.satCode ? [] : ["clave SAT"]),
      ...(p.unit.satCode ? [] : [`clave SAT de la unidad ${p.unit.name}`]),
      ...(p.weightKg ? [] : ["peso"]),
    ]);

  return {
    needed: needsWaybill(t.federalRoad, vehicle.satConfig),
    missing: [...missing.values()],
    /** La Carta Porte lleva un solo punto de salida. */
    origins: [...origins.values()].map((b) => b.name),
    /** Materiales peligrosos o medicamentos, que todavía no se timbran. */
    special: [...new Set(goods.filter((p) => p.specialCargo).map((p) => p.name))],
  };
}
