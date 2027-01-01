import "server-only";
import type { Ctx } from "@/core/context";
import { dateLabel, dateText, today } from "@/core/dates";
import { db } from "@/core/db";
import { SERVICE_TYPES, type ServiceType } from "@/core/fleet";
import { contains, inDates, pageArgs, sortBy, type ListParams } from "@/core/list";
import { decimalText, formatMoney } from "@/core/money";
import { phoneContains } from "@/core/phone";
import type { Prisma } from "@/generated/prisma/client";
import { mostUrgent } from "./expiry";
import type { DriverValues, ServiceValues, VehicleValues } from "./schemas";

type VehicleKm = { id: string; odometer: number | null };

/** Para cada vehículo, el servicio más urgente que le toca. */
async function nextServices(companyId: string, vehicles: VehicleKm[]) {
  const last = await db.vehicleService.findMany({
    where: { companyId, vehicleId: { in: vehicles.map((v) => v.id) }, cancelled: false },
    distinct: ["vehicleId", "type"],
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    select: { vehicleId: true, type: true, nextDate: true, nextOdometer: true },
  });
  return ({ id, odometer }: VehicleKm) =>
    mostUrgent(
      last.filter((s) => s.vehicleId === id).map((s) => ({ ...s, nextDate: dateText(s.nextDate) })),
      odometer,
      today(),
    );
}

export async function listVehicles({ companyId }: Ctx, params: ListParams) {
  const { q, filters } = params;
  const where = {
    companyId,
    active: filters.estado !== "archivados",
    ...(q && {
      OR: [
        { name: contains(q) },
        // Se guardan sin guiones ni espacios.
        { plates: contains(q.replace(/[\s-]/g, "") || q) },
        { brand: contains(q) },
        { model: contains(q) },
        { driver: { name: contains(q) } },
      ],
    }),
  };
  const [rows, total] = await Promise.all([
    db.vehicle.findMany({
      where,
      include: { driver: { select: { name: true } } },
      orderBy: sortBy<Prisma.VehicleOrderByWithRelationInput>(
        params,
        {
          nombre: (name) => ({ name }),
          placas: (plates) => ({ plates }),
          chofer: (name) => ({ driver: { name } }),
          poliza: (sort) => ({ policyExpiresAt: { sort, nulls: "last" } }),
        },
        [{ name: "asc" }, { id: "asc" }],
      ),
      ...pageArgs(params),
    }),
    db.vehicle.count({ where }),
  ]);
  const next = await nextServices(companyId, rows);
  return { rows: rows.map((v) => ({ ...v, next: next(v) })), total };
}

/** Vehículo con la forma que espera el formulario. */
export async function getVehicle({ companyId }: Ctx, id: string): Promise<VehicleValues | null> {
  const v = await db.vehicle.findFirst({ where: { id, companyId } });
  return (
    v && {
      name: v.name,
      plates: v.plates,
      brand: v.brand ?? "",
      model: v.model ?? "",
      year: v.year?.toString() ?? "",
      maxLoadKg: v.maxLoadKg?.toString() ?? "",
      odometer: v.odometer?.toString() ?? "",
      driverId: v.driverId ?? "",
      satConfig: v.satConfig ?? "",
      grossTons: v.grossTons?.toString() ?? "",
      permitType: v.permitType ?? "",
      permitNumber: v.permitNumber ?? "",
      insurer: v.insurer ?? "",
      policyNumber: v.policyNumber ?? "",
      policyExpiresAt: dateText(v.policyExpiresAt),
      active: v.active,
    }
  );
}

export async function listDrivers({ companyId }: Ctx, params: ListParams) {
  const { q, filters } = params;
  const where = {
    companyId,
    active: filters.estado !== "archivados",
    ...(q && {
      OR: [
        { name: contains(q) },
        ...phoneContains(q),
        { taxId: contains(q) },
        { licenseNumber: contains(q) },
      ],
    }),
  };
  const [rows, total] = await Promise.all([
    db.driver.findMany({
      where,
      orderBy: sortBy<Prisma.DriverOrderByWithRelationInput>(
        params,
        {
          nombre: (name) => ({ name }),
          licencia: (sort) => ({ licenseExpiresAt: { sort, nulls: "last" } }),
        },
        [{ name: "asc" }, { id: "asc" }],
      ),
      ...pageArgs(params),
    }),
    db.driver.count({ where }),
  ]);
  return { rows, total };
}

/** Chofer con la forma que espera el formulario. */
export async function getDriver({ companyId }: Ctx, id: string): Promise<DriverValues | null> {
  const d = await db.driver.findFirst({ where: { id, companyId } });
  return (
    d && {
      name: d.name,
      phone: d.phone ?? "",
      membershipId: d.membershipId ?? "",
      taxId: d.taxId ?? "",
      licenseNumber: d.licenseNumber ?? "",
      licenseType: d.licenseType ?? "",
      licenseExpiresAt: dateText(d.licenseExpiresAt),
      active: d.active,
    }
  );
}

/** Choferes activos para elegir, más `current` aunque esté archivado. Con `all`, también los demás. */
export const driverOptions = async ({ companyId }: Ctx, current = "", all = false) =>
  (
    await db.driver.findMany({
      where: { companyId, ...(!all && { OR: [{ active: true }, { id: current }] }) },
      orderBy: [{ name: "asc" }, { id: "asc" }],
    })
  ).map((d) => ({ value: d.id, label: d.name }));

/** Vehículos activos para elegir, más `current` aunque esté archivado. Con `all`, también los demás. */
export const vehicleOptions = async ({ companyId }: Ctx, current = "", all = false) =>
  (
    await db.vehicle.findMany({
      where: { companyId, ...(!all && { OR: [{ active: true }, { id: current }] }) },
      orderBy: [{ name: "asc" }, { id: "asc" }],
    })
  ).map((v) => ({
    value: v.id,
    label: `${v.name} · ${v.plates}`,
    driverId: v.driverId,
    satConfig: v.satConfig,
  }));

/** Servicios de un vehículo: cuántos, cuánto se ha gastado y cuál sigue. */
export async function vehicleServices({ companyId }: Ctx, vehicleId: string) {
  const where = { companyId, vehicleId, cancelled: false };
  const [total, vehicle] = await Promise.all([
    db.vehicleService.aggregate({ where, _count: true, _sum: { cost: true } }),
    db.vehicle.findFirstOrThrow({ where: { id: vehicleId, companyId } }),
  ]);
  return {
    count: total._count,
    spent: total._sum.cost && formatMoney(total._sum.cost),
    next: (await nextServices(companyId, [vehicle]))(vehicle),
  };
}

export async function listServices({ companyId }: Ctx, params: ListParams) {
  const { q, filters } = params;
  const where = {
    companyId,
    cancelled: filters.estado === "anulados",
    date: inDates(params),
    ...(filters.vehiculo && { vehicleId: filters.vehiculo }),
    ...(Object.hasOwn(SERVICE_TYPES, filters.tipo) && { type: filters.tipo as ServiceType }),
    ...(q && {
      OR: [
        { description: contains(q) },
        { reference: contains(q) },
        { vehicle: { name: contains(q) } },
        { vehicle: { plates: contains(q.replace(/[\s-]/g, "") || q) } },
        { supplier: { name: contains(q) } },
      ],
    }),
  };
  const [rows, total] = await Promise.all([
    db.vehicleService.findMany({
      where,
      include: { vehicle: { select: { name: true } }, supplier: { select: { name: true } } },
      orderBy: sortBy<Prisma.VehicleServiceOrderByWithRelationInput>(
        params,
        {
          fecha: (date) => ({ date }),
          vehiculo: (name) => ({ vehicle: { name } }),
          costo: (sort) => ({ cost: { sort, nulls: "last" } }),
        },
        [{ date: "desc" }, { createdAt: "desc" }],
      ),
      ...pageArgs(params),
    }),
    db.vehicleService.count({ where }),
  ]);
  return {
    rows: rows.map((s) => ({
      id: s.id,
      date: dateLabel(s.date),
      vehicle: s.vehicle.name,
      type: SERVICE_TYPES[s.type],
      description: s.description,
      odometer: s.odometer,
      supplier: s.supplier?.name,
      cost: s.cost && formatMoney(s.cost),
    })),
    total,
  };
}

/** Servicio con la forma que espera el formulario. */
export async function getService({ companyId }: Ctx, id: string): Promise<ServiceValues | null> {
  const s = await db.vehicleService.findFirst({
    where: { id, companyId },
    include: { supplier: { select: { name: true } } },
  });
  return (
    s && {
      vehicleId: s.vehicleId,
      date: dateText(s.date),
      type: s.type,
      description: s.description,
      odometer: s.odometer?.toString() ?? "",
      supplierId: s.supplierId ?? "",
      supplierLabel: s.supplier?.name ?? "",
      reference: s.reference ?? "",
      cost: s.cost ? decimalText(s.cost) : "",
      nextDate: dateText(s.nextDate),
      nextOdometer: s.nextOdometer?.toString() ?? "",
      cancelled: s.cancelled,
    }
  );
}
