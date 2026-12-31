"use server";
import { z } from "zod";
import { action } from "@/core/action";
import { getContext } from "@/core/context";
import { can } from "@/core/permissions";
import { searchContacts } from "@/modules/contacts";
import { driverSchema, serviceSchema, vehicleSchema } from "./schemas";
import * as service from "./service";

const id = z.string().min(1).nullable();

export const saveVehicle = action(
  "fleet.write",
  z.object({ id, values: vehicleSchema }),
  (ctx, { id, values }) => service.saveVehicle(ctx, id, values),
);

export const saveDriver = action(
  "fleet.write",
  z.object({ id, values: driverSchema }),
  (ctx, { id, values }) => service.saveDriver(ctx, id, values),
);

export const saveService = action(
  "fleet.write",
  z.object({ id, values: serviceSchema }),
  (ctx, { id, values }) => service.saveService(ctx, id, values),
);

/** Talleres: los proveedores activos. */
export async function findWorkshops(q: string) {
  const ctx = await getContext();
  if (!ctx || !can(ctx.permissions, "fleet.write")) return [];
  return searchContacts(ctx, String(q).slice(0, 100), "isSupplier");
}
