"use server";
import { z } from "zod";
import { action } from "@/core/action";
import { getContext } from "@/core/context";
import { UserError } from "@/core/errors";
import { can, type Permission } from "@/core/permissions";
import { bridgeSchema, deviceSchema } from "./schemas";
import * as service from "./service";

const id = z.string().min(1);

export const saveBridge = action(
  "pos.supervise",
  z.object({ id: id.nullable(), values: bridgeSchema }),
  (ctx, { id, values }) => service.saveBridge(ctx, id, values),
);

export const saveDevice = action(
  "pos.supervise",
  z.object({ id: id.nullable(), values: deviceSchema }),
  (ctx, { id, values }) => service.saveDevice(ctx, id, values),
);

export const discardJob = action("pos.order", id, service.discardJob);

type Ctx = NonNullable<Awaited<ReturnType<typeof getContext>>>;

/** Como `action`, para lo que responde un dato y no cambia la pantalla. */
async function ask(
  permission: Permission,
  run: (ctx: Ctx) => Promise<string>,
): Promise<{ error?: string; value?: string }> {
  const ctx = await getContext();
  if (!ctx || !can(ctx.permissions, permission)) return { error: "No tienes permiso." };
  try {
    return { value: await run(ctx) };
  } catch (e) {
    if (e instanceof UserError) return { error: e.message };
    throw e;
  }
}

/** Devuelve la clave nueva. Es la única vez que se puede ver. */
export const renewKey = async (bridgeId: string) =>
  ask("pos.supervise", (ctx) => service.renewKey(ctx, id.parse(bridgeId)));
export const testDevice = async (deviceId: string) =>
  ask("pos.supervise", (ctx) => service.testDevice(ctx, id.parse(deviceId)));
/** Peso en kilos de la báscula de su caja. */
export const weigh = async () => ask("pos.use", service.weigh);
