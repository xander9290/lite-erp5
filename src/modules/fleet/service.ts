import "server-only";
import { audit } from "@/core/audit";
import type { Ctx } from "@/core/context";
import { utc } from "@/core/dates";
import { db, type Tx } from "@/core/db";
import { UserError } from "@/core/errors";
import type { DriverInput, ServiceInput, VehicleInput } from "./schemas";

const date = (iso: string | null) => (iso ? utc(iso) : null);
const archived = ({ active }: { active: boolean }) => (active ? "" : ", que está archivado");

/** El kilometraje del vehículo solo sube; si quedó mal, se corrige en el vehículo. */
export async function raiseOdometer(tx: Tx, ctx: Ctx, id: string, odometer: number) {
  const { count } = await tx.vehicle.updateMany({
    where: {
      id,
      companyId: ctx.companyId,
      OR: [{ odometer: null }, { odometer: { lt: odometer } }],
    },
    data: { odometer },
  });
  if (count) await audit(tx, ctx, "update", "vehicle", id, { odometer });
}

export function saveVehicle(ctx: Ctx, id: string | null, input: VehicleInput) {
  const { companyId } = ctx;
  const { plates, driverId } = input;
  return db.$transaction(async (tx) => {
    const current = id && (await tx.vehicle.findFirst({ where: { id, companyId } }));
    if (id && !current) throw new UserError("El vehículo no existe.");
    const owner = await tx.vehicle.findFirst({
      where: { companyId, plates, ...(id && { NOT: { id } }) },
    });
    if (owner) throw new UserError(`Esas placas ya las tiene ${owner.name}${archived(owner)}.`);
    if (driverId && driverId !== (current && current.driverId))
      if (!(await tx.driver.findFirst({ where: { id: driverId, companyId, active: true } })))
        throw new UserError("El chofer no existe o está archivado.");

    const data = { ...input, policyExpiresAt: date(input.policyExpiresAt) };
    const vehicle = id
      ? await tx.vehicle.update({ where: { id, companyId }, data })
      : await tx.vehicle.create({ data: { ...data, companyId } });
    await audit(tx, ctx, id ? "update" : "create", "vehicle", vehicle.id, input);
    return vehicle;
  });
}

export function saveDriver(ctx: Ctx, id: string | null, input: DriverInput) {
  const { companyId } = ctx;
  const { membershipId } = input;
  return db.$transaction(async (tx) => {
    const current = id && (await tx.driver.findFirst({ where: { id, companyId } }));
    if (id && !current) throw new UserError("El chofer no existe.");
    if (membershipId && membershipId !== (current && current.membershipId)) {
      if (
        !(await tx.membership.findFirst({ where: { id: membershipId, companyId, active: true } }))
      )
        throw new UserError("El usuario no existe o está inactivo.");
      const owner = await tx.driver.findFirst({ where: { companyId, membershipId } });
      if (owner) throw new UserError(`Ese usuario ya es de ${owner.name}${archived(owner)}.`);
    }

    const data = { ...input, licenseExpiresAt: date(input.licenseExpiresAt) };
    const driver = id
      ? await tx.driver.update({ where: { id, companyId }, data })
      : await tx.driver.create({ data: { ...data, companyId } });
    await audit(tx, ctx, id ? "update" : "create", "driver", driver.id, input);
    return driver;
  });
}

export function saveService(ctx: Ctx, id: string | null, input: ServiceInput) {
  const { companyId } = ctx;
  const { vehicleId, supplierId, odometer } = input;
  return db.$transaction(async (tx) => {
    const current = id && (await tx.vehicleService.findFirst({ where: { id, companyId } }));
    if (id && !current) throw new UserError("El servicio no existe.");
    const vehicle = await tx.vehicle.findFirst({ where: { id: vehicleId, companyId } });
    if (!vehicle || (!vehicle.active && vehicleId !== (current && current.vehicleId)))
      throw new UserError("El vehículo no existe o está archivado.");
    if (supplierId && supplierId !== (current && current.supplierId)) {
      const where = { id: supplierId, companyId, active: true, isSupplier: true };
      if (!(await tx.contact.findFirst({ where })))
        throw new UserError("El taller no existe o ya no es un proveedor activo.");
    }

    const fields = {
      vehicleId,
      date: input.date,
      type: input.type,
      description: input.description,
      odometer,
      supplierId,
      reference: input.reference,
      cost: input.cost,
      nextDate: input.nextDate,
      nextOdometer: input.nextOdometer,
      cancelled: input.cancelled,
    };
    const data = { ...fields, date: utc(input.date), nextDate: date(input.nextDate) };
    const service = id
      ? await tx.vehicleService.update({ where: { id, companyId }, data })
      : await tx.vehicleService.create({ data: { ...data, companyId } });
    await audit(tx, ctx, id ? "update" : "create", "vehicleService", service.id, fields);

    if (odometer !== null && odometer !== (current && current.odometer) && !input.cancelled)
      await raiseOdometer(tx, ctx, vehicleId, odometer);
    return service;
  });
}
