import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { audit } from "@/core/audit";
import type { Ctx } from "@/core/context";
import { db, type Tx } from "@/core/db";
import { UserError } from "@/core/errors";
import type { Device, Prisma } from "@/generated/prisma/client";
import { DRAWER_PULSE, printData, type PrintLine } from "./escpos";
import type { BridgeInput, DeviceInput, Report } from "./schemas";

const SECOND = 1000;
const ago = (ms: number) => new Date(Date.now() - ms);
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** El puente pregunta al menos cada 20 segundos. */
const ALIVE = 45 * SECOND;
export const isConnected = (bridge: { seenAt: Date | null }) =>
  !!bridge.seenAt && bridge.seenAt > ago(ALIVE);

const hash = (key: string) => createHash("sha256").update(key).digest("hex");

/** Puente de la sucursal activa; ya creado, se queda en la suya. */
export function saveBridge(ctx: Ctx, id: string | null, input: BridgeInput) {
  const { companyId, branchId } = ctx;
  return db.$transaction(async (tx) => {
    const bridge = id
      ? await tx.bridge.update({
          where: { id, companyId, branchId: { in: ctx.branchIds } },
          data: input,
        })
      : await tx.bridge.create({ data: { ...input, companyId, branchId } });
    await audit(tx, ctx, id ? "update" : "create", "bridge", bridge.id, input);
    return bridge;
  });
}

/** Clave nueva del puente; la anterior deja de servir. Solo se guarda su huella. */
export function renewKey(ctx: Ctx, id: string) {
  const key = randomBytes(24).toString("base64url");
  return db.$transaction(async (tx) => {
    await tx.bridge.update({
      where: { id, companyId: ctx.companyId, branchId: { in: ctx.branchIds } },
      data: { keyHash: hash(key), seenAt: null },
    });
    await audit(tx, ctx, "update", "bridge", id, { keyRenewed: true });
    return key;
  });
}

export function saveDevice(ctx: Ctx, id: string | null, input: DeviceInput) {
  const { companyId } = ctx;
  const { areaIds, printsBills, ...rest } = input;
  return db.$transaction(async (tx) => {
    const current =
      id && (await tx.device.findFirst({ where: { id, companyId }, include: { bridge: true } }));
    if (id && (!current || !ctx.branchIds.includes(current.bridge.branchId)))
      throw new UserError("El equipo no existe.");
    if (current && current.type !== input.type)
      throw new UserError("El tipo no se cambia. Archívalo y crea otro.");
    const branchId = current ? current.bridge.branchId : ctx.branchId;
    if (!(await tx.bridge.count({ where: { id: input.bridgeId, companyId, branchId } })))
      throw new UserError("El puente no existe o es de otra sucursal.");
    const isPrinter = input.type === "PRINTER";
    const areas = isPrinter
      ? await tx.prepArea.findMany({ where: { id: { in: areaIds }, companyId } })
      : [];
    const data = { ...rest, printsBills: isPrinter && printsBills };
    const chosen = areas.map(({ id }) => ({ id }));
    const device = id
      ? await tx.device.update({
          where: { id, companyId },
          data: { ...data, areas: { set: chosen } },
        })
      : await tx.device.create({ data: { ...data, companyId, areas: { connect: chosen } } });
    if (!input.active) await cancelJobs(tx, { deviceId: device.id }, "El equipo se archivó.");
    await audit(tx, ctx, id ? "update" : "create", "device", device.id, {
      ...data,
      areas: areas.map((a) => a.name).join(", "),
    });
    return device;
  });
}

const cancelJobs = (tx: Tx, where: Prisma.DeviceJobWhereInput, error: string) =>
  tx.deviceJob.updateMany({
    where: { status: { in: ["PENDING", "TAKEN"] }, ...where },
    data: { status: "CANCELLED", error, data: null, doneAt: new Date() },
  });

type Target = Pick<Device, "id" | "companyId" | "columns">;

/** Deja algo por imprimir. Va en la transacción de quien lo pide: si esa falla, no se imprime. */
export const queuePrint = (tx: Tx, device: Target, title: string, lines: PrintLine[]) =>
  tx.deviceJob.create({
    data: {
      companyId: device.companyId,
      deviceId: device.id,
      type: "PRINT",
      title,
      data: Buffer.from(printData(device.columns, lines)),
    },
  });

/** Impresoras de una sucursal que sacan esto solas. */
export const printersFor = (
  tx: Tx,
  companyId: string,
  branchId: string,
  use: Pick<Prisma.DeviceWhereInput, "areas" | "printsBills">,
) =>
  tx.device.findMany({
    where: {
      ...{ companyId, type: "PRINTER", active: true },
      ...use,
      bridge: { branchId, active: true },
    },
    orderBy: { name: "asc" },
  });

/** Impresora del ticket de una caja, si tiene. */
export async function registerPrinter(tx: Tx, companyId: string, registerId: string) {
  const register = await tx.register.findFirst({
    where: { id: registerId, companyId, printer: { active: true, bridge: { active: true } } },
    include: { printer: true },
  });
  return register?.printer && { ...register.printer, hasDrawer: register.hasDrawer };
}

/** Abre el cajón de una caja. Devuelve `false` si no tiene uno conectado. */
export async function openDrawer(tx: Tx, companyId: string, registerId: string, title: string) {
  const printer = await registerPrinter(tx, companyId, registerId);
  if (!printer?.hasDrawer) return false;
  await tx.deviceJob.create({
    data: {
      ...{ companyId, deviceId: printer.id, type: "DRAWER", title },
      data: Buffer.from(DRAWER_PULSE),
    },
  });
  return true;
}

/** Espera a que el puente haga algo. Lo que no alcance a empezar se cancela. */
async function finish(id: string, wait = 8 * SECOND) {
  const end = Date.now() + wait;
  while (Date.now() < end) {
    const job = await db.deviceJob.findUniqueOrThrow({ where: { id } });
    if (job.status === "DONE") return job.result;
    if (job.error) {
      await cancelJobs(db, { id }, job.error);
      throw new UserError(job.error);
    }
    await sleep(150);
  }
  await cancelJobs(db, { id }, "No respondió a tiempo.");
  throw new UserError("El equipo no respondió a tiempo.");
}

function assertConnected(bridge: { name: string; seenAt: Date | null; active: boolean }) {
  if (!bridge.active || !isConnected(bridge))
    throw new UserError(`El puente ${bridge.name} no está conectado.`);
}

async function readScale(where: Prisma.DeviceWhereInput) {
  const scale = await db.device.findFirst({
    where: { ...where, type: "SCALE", active: true },
    include: { bridge: true },
  });
  if (!scale) throw new UserError("No hay una báscula activa.");
  assertConnected(scale.bridge);
  const { id } = await db.deviceJob.create({
    data: { companyId: scale.companyId, deviceId: scale.id, type: "WEIGH", title: "Peso" },
  });
  return (await finish(id))!;
}

/** Peso en kilos, ya estable, de la báscula de la caja donde tiene su turno. */
export const weigh = ({ companyId, userId }: Ctx) =>
  readScale({
    companyId,
    weighs: { some: { shifts: { some: { cashierId: userId, closedAt: null } } } },
  });

/** Imprime una hoja de prueba o lee el peso, y espera el resultado. */
export async function testDevice(ctx: Ctx, id: string) {
  const mine = { id, companyId: ctx.companyId, bridge: { branchId: { in: ctx.branchIds } } };
  const device = await db.device.findFirst({
    where: { ...mine, active: true },
    include: { bridge: true },
  });
  if (!device) throw new UserError("El equipo no existe o está archivado.");
  if (device.type === "SCALE") return `Peso: ${await readScale(mine)} kg`;
  assertConnected(device.bridge);
  const job = await queuePrint(db, device, "Prueba", [
    { text: device.name, center: true, big: true },
    { text: "Prueba de impresión", center: true },
    "---",
    { text: "Acentos: á é í ó ú ñ Ñ ¿ ¡ ×" },
    { left: "Ancho completo", right: "$1,234.50" },
  ]);
  await finish(job.id);
  return "La impresora la recibió. Revisa el papel.";
}

/** Descarta algo que sigue sin imprimirse en la sucursal activa. */
export async function discardJob({ companyId, branchId }: Ctx, id: string) {
  const { count } = await cancelJobs(
    db,
    { id, companyId, device: { bridge: { branchId } } },
    "Descartado",
  );
  if (!count) throw new UserError("Ya se imprimió o se descartó.");
}

/** Cuánto sirve cada cosa: un cajón no debe abrirse, ni un peso leerse, minutos después. */
const EXPIRES = { DRAWER: 15 * SECOND, WEIGH: 10 * SECOND, PRINT: 12 * 3600 * SECOND };
const RETRY = 10 * SECOND;
/** Si el puente se apagó con algo en las manos, se le vuelve a dar. */
const LOST = 60 * SECOND;
const KEEP = 7 * 24 * 3600 * SECOND;

/** Atiende al puente con esta clave: anota cómo le fue y le da lo que sigue, esperando a que haya. */
export async function serveBridge(
  key: string,
  { results, reportOnly }: Report,
  { signal, wait = 20 * SECOND }: { signal?: AbortSignal; wait?: number } = {},
) {
  const bridge = await db.bridge.findFirst({
    where: { keyHash: hash(key), active: true },
    include: { branch: true },
  });
  if (!bridge) return null;
  const mine = { companyId: bridge.companyId, device: { bridgeId: bridge.id } };
  for (const { id, error, result } of results)
    await db.deviceJob.updateMany({
      where: { ...mine, id, status: "TAKEN" },
      data: error
        ? { status: "PENDING", error, nextAt: new Date(Date.now() + RETRY) }
        : { status: "DONE", error: null, result, data: null, doneAt: new Date() },
    });
  if (reportOnly) return { jobs: [] };

  await db.bridge.update({ where: { id: bridge.id }, data: { seenAt: new Date() } });
  for (const type of ["DRAWER", "WEIGH", "PRINT"] as const)
    await cancelJobs(
      db,
      { ...mine, type, createdAt: { lt: ago(EXPIRES[type]) } },
      "Pasó demasiado tiempo.",
    );
  await db.deviceJob.updateMany({
    where: { ...mine, status: "TAKEN", takenAt: { lt: ago(LOST) } },
    data: { status: "PENDING" },
  });
  await db.deviceJob.deleteMany({
    where: { ...mine, status: { in: ["DONE", "CANCELLED"] }, doneAt: { lt: ago(KEEP) } },
  });

  const end = Date.now() + wait;
  for (;;) {
    const due = {
      ...mine,
      status: "PENDING" as const,
      nextAt: { lte: new Date() },
      device: { bridgeId: bridge.id, active: true },
    };
    const next = await db.deviceJob.findMany({
      where: due,
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      take: 20,
    });
    // Si el puente ya se fue, lo tomará cuando regrese.
    if (signal?.aborted) return { jobs: [] };
    if (next.length) {
      const taken = await db.deviceJob.updateManyAndReturn({
        where: { id: { in: next.map((j) => j.id) }, status: "PENDING" },
        data: { status: "TAKEN", takenAt: new Date() },
        include: { device: true },
      });
      if (taken.length)
        return {
          jobs: taken
            .sort((a, b) => +a.createdAt - +b.createdAt)
            .map(({ id, type, title, data, device }) => ({
              ...{ id, type, title, deviceId: device.id, address: device.address },
              ...(type === "WEIGH"
                ? { command: device.command, baud: device.baud }
                : { data: Buffer.from(data ?? []).toString("base64") }),
            })),
        };
    }
    if (Date.now() >= end) return { jobs: [] };
    await sleep(400);
  }
}
