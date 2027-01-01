import "server-only";
import { hashPassword, verifyPassword } from "better-auth/crypto";
import { audit } from "@/core/audit";
import type { Ctx } from "@/core/context";
import { formatDateTime } from "@/core/dates";
import { db } from "@/core/db";
import { UserError } from "@/core/errors";
import { can } from "@/core/permissions";
import type { SupervisorKeyInput } from "./schemas";

const MAX_FAILS = 5;
const LOCK_MINUTES = 15;

/** Quien supervisa cajas en la sucursal y ya tiene su clave. */
async function withKey({ companyId }: Ctx, branchId: string) {
  const found = await db.membership.findMany({
    where: {
      companyId,
      active: true,
      supervisorKey: { hash: { not: null } },
      OR: [{ allBranches: true }, { branches: { some: { id: branchId } } }],
    },
    include: { user: true, role: true },
    orderBy: { user: { name: "asc" } },
  });
  return found.filter((m) => can(m.role.permissions, "pos.supervise"));
}

export const supervisorOptions = async (ctx: Ctx, branchId: string) =>
  (await withKey(ctx, branchId)).map((m) => ({ value: m.id, label: m.user.name }));

/**
 * Comprueba algo secreto de un supervisor. Los fallos se guardan aunque la acción no siga,
 * y varios seguidos lo bloquean un rato.
 */
async function attempt(
  ctx: Ctx,
  { id, userId }: { id: string; userId: string },
  secret: string,
  hashOf: (key: { hash: string | null }) => string | null,
  wrong: string,
) {
  const { companyId } = ctx;
  const error = await db.$transaction(async (tx) => {
    // De uno en uno: probar varias a la vez no da más intentos.
    await tx.$queryRaw`SELECT 1 FROM "Membership" WHERE "id" = ${id} FOR NO KEY UPDATE`;
    const key = await tx.supervisorKey.upsert({
      where: { membershipId: id },
      create: { membershipId: id, companyId },
      update: {},
    });
    const wait = key.lockedUntil ? key.lockedUntil.getTime() - Date.now() : 0;
    if (wait > 0) return `Bloqueada por intentos fallidos. Espera ${Math.ceil(wait / 60_000)} min.`;
    const hash = hashOf(key);
    const isRight = !!hash && (await verifyPassword({ hash, password: secret }));
    const fails = isRight ? 0 : key.fails + 1;
    const locks = fails >= MAX_FAILS;
    const lockedUntil = locks ? new Date(Date.now() + LOCK_MINUTES * 60_000) : null;
    await tx.supervisorKey.update({
      where: { membershipId: id },
      data: {
        fails: locks ? 0 : fails,
        lockedUntil,
      },
    });
    if (lockedUntil)
      await audit(tx, ctx, "update", "user", userId, {
        supervisorKey: `Bloqueada por intentos fallidos hasta ${formatDateTime(lockedUntil)}`,
      });
    if (isRight) return null;
    return locks ? `${wrong} Se bloqueó ${LOCK_MINUTES} min.` : wrong;
  });
  if (error) throw new UserError(error);
}

/** Quien supervisa autoriza con su clave desde la sesión de otro. Devuelve su nombre. */
export async function authorize(ctx: Ctx, branchId: string, supervisorId: string, key: string) {
  const supervisor = (await withKey(ctx, branchId)).find((m) => m.id === supervisorId);
  if (!supervisor) throw new UserError("Elige quién autoriza.");
  await attempt(ctx, supervisor, key, (k) => k.hash, "La clave no es correcta.");
  return supervisor.user.name;
}

/** Quien consulta algo reservado confirma que es quien dice, con su propia clave. */
export async function confirmKey(ctx: Ctx, key: string) {
  const { companyId, userId } = ctx;
  if (!(await hasKey(ctx))) throw new UserError("Primero crea tu clave de supervisor.");
  const me = await db.membership.findUniqueOrThrow({
    where: { userId_companyId: { userId, companyId } },
  });
  await attempt(ctx, me, key, (k) => k.hash, "La clave no es correcta.");
}

/** Cada quien crea o cambia la suya, con su contraseña: una sesión abierta no basta. */
export async function saveKey(ctx: Ctx, { password, key }: SupervisorKeyInput) {
  const { companyId, userId } = ctx;
  const me = await db.membership.findUniqueOrThrow({
    where: { userId_companyId: { userId, companyId } },
  });
  const account = await db.account.findFirst({ where: { userId, providerId: "credential" } });
  await attempt(
    ctx,
    me,
    password,
    () => account && account.password,
    "Tu contraseña no es correcta.",
  );
  const hash = await hashPassword(key);
  await db.$transaction(async (tx) => {
    await tx.supervisorKey.update({ where: { membershipId: me.id }, data: { hash } });
    await audit(tx, ctx, "update", "user", userId, {
      supervisorKey: `Cambiada ${formatDateTime(new Date())}`,
    });
  });
  return { id: me.id };
}

export const hasKey = async ({ companyId, userId }: Ctx) =>
  !!(await db.supervisorKey.findFirst({
    where: { companyId, hash: { not: null }, membership: { userId } },
  }));
