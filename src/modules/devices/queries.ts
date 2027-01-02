import "server-only";
import type { Ctx } from "@/core/context";
import { formatDateTime } from "@/core/dates";
import { db } from "@/core/db";
import { DEVICE_TYPES } from "@/core/devices";
import { contains, matching, pageArgs, type ListParams } from "@/core/list";
import type { DeviceType } from "@/generated/prisma/client";
import type { BridgeValues, DeviceValues } from "./schemas";
import { isConnected } from "./service";

const bridgeStatus = (b: { keyHash: string | null; seenAt: Date | null }) =>
  !b.keyHash
    ? "Falta su clave"
    : isConnected(b)
      ? "Conectado"
      : b.seenAt
        ? `Sin conexión desde ${formatDateTime(b.seenAt)}`
        : "Nunca se ha conectado";

/** Los de la sucursal activa. */
export async function listBridges({ companyId, branchId }: Ctx, params: ListParams) {
  const { filters } = params;
  const where = {
    ...{ companyId, branchId, active: filters.estado !== "archivados" },
    ...matching(params, (q) => [{ name: contains(q) }]),
  };
  const [rows, total] = await Promise.all([
    db.bridge.findMany({
      where,
      include: { _count: { select: { devices: { where: { active: true } } } } },
      orderBy: [{ name: "asc" }, { id: "asc" }],
      ...pageArgs(params),
    }),
    db.bridge.count({ where }),
  ]);
  return {
    rows: rows.map((b) => ({
      id: b.id,
      name: b.name,
      devices: b._count.devices,
      status: bridgeStatus(b),
      connected: isConnected(b),
    })),
    total,
  };
}

export async function getBridge(ctx: Ctx, id: string) {
  const b = await db.bridge.findFirst({
    where: { id, companyId: ctx.companyId, branchId: { in: ctx.branchIds } },
  });
  return (
    b && {
      values: { name: b.name, active: b.active } satisfies BridgeValues,
      status: bridgeStatus(b),
      connected: isConnected(b),
      hasKey: !!b.keyHash,
    }
  );
}

export const bridgeOptions = async ({ companyId }: Ctx, branchId: string, current = "") =>
  (
    await db.bridge.findMany({
      where: { companyId, branchId, OR: [{ active: true }, { id: current }] },
      orderBy: { name: "asc" },
    })
  ).map((b) => ({ value: b.id, label: b.name }));

/** Equipos de una sucursal que puede usar una caja. */
export const deviceOptions = async (
  { companyId }: Ctx,
  branchId: string,
  type: DeviceType,
  current?: string | null,
) =>
  (
    await db.device.findMany({
      where: {
        ...{ companyId, type, bridge: { branchId } },
        OR: [{ active: true }, { id: current ?? "" }],
      },
      orderBy: { name: "asc" },
    })
  ).map((d) => ({ value: d.id, label: d.name }));

export async function listDevices({ companyId, branchId }: Ctx, params: ListParams) {
  const { filters } = params;
  const where = {
    ...{ companyId, bridge: { branchId }, active: filters.estado !== "archivados" },
    ...matching(params, (q) => [{ name: contains(q) }, { address: contains(q) }]),
  };
  const [rows, total] = await Promise.all([
    db.device.findMany({
      where,
      include: { bridge: true, prints: true, weighs: true, areas: true },
      orderBy: [{ name: "asc" }, { id: "asc" }],
      ...pageArgs(params),
    }),
    db.device.count({ where }),
  ]);
  return {
    rows: rows.map((d) => ({
      id: d.id,
      name: d.name,
      type: DEVICE_TYPES[d.type],
      address: d.address,
      uses: [
        ...[...d.areas, ...d.prints, ...d.weighs].map((r) => r.name),
        ...(d.printsBills ? ["Cuentas de las mesas"] : []),
      ].join(", "),
      bridge: d.bridge.name,
      status: bridgeStatus(d.bridge),
      connected: isConnected(d.bridge),
    })),
    total,
  };
}

export async function getDevice(ctx: Ctx, id: string) {
  const d = await db.device.findFirst({
    where: { id, companyId: ctx.companyId, bridge: { branchId: { in: ctx.branchIds } } },
    include: { bridge: true, areas: true },
  });
  const values: DeviceValues | null = d && {
    ...{ name: d.name, bridgeId: d.bridgeId, type: d.type, address: d.address },
    columns: String(d.columns) as DeviceValues["columns"],
    areaIds: d.areas.map((a) => a.id),
    printsBills: d.printsBills,
    command: d.command,
    baud: String(d.baud) as DeviceValues["baud"],
    active: d.active,
  };
  return d && values && { values, branchId: d.bridge.branchId };
}

/** Lo que sigue sin imprimirse después de un momento razonable, en la sucursal activa. */
const waiting = ({ companyId, branchId }: Ctx) => ({
  ...{ companyId, type: "PRINT" as const, status: { in: ["PENDING" as const, "TAKEN" as const] } },
  device: { bridge: { branchId } },
  OR: [{ error: { not: null } }, { createdAt: { lt: new Date(Date.now() - 15_000) } }],
});

export const countWaiting = (ctx: Ctx) => db.deviceJob.count({ where: waiting(ctx) });

export const listWaiting = async (ctx: Ctx) =>
  (
    await db.deviceJob.findMany({
      where: waiting(ctx),
      include: { device: { include: { bridge: true } } },
      orderBy: { createdAt: "asc" },
      take: 100,
    })
  ).map((j) => ({
    id: j.id,
    at: formatDateTime(j.createdAt),
    title: j.title,
    device: j.device.name,
    problem: isConnected(j.device.bridge)
      ? (j.error ?? "En espera")
      : `El puente ${j.device.bridge.name} no está conectado.`,
  }));
