import "server-only";
import type { Ctx } from "@/core/context";
import { db } from "@/core/db";
import { contains, pageArgs, type ListParams } from "@/core/list";
import type { CustomFieldValues } from "./schemas";

export async function listMembers({ companyId }: Ctx, params: ListParams) {
  const where = {
    companyId,
    user: { OR: [{ name: contains(params.q) }, { email: contains(params.q) }] },
  };
  const [rows, total] = await Promise.all([
    db.membership.findMany({
      where,
      select: {
        id: true,
        active: true,
        user: { select: { name: true, email: true } },
        role: { select: { name: true } },
      },
      orderBy: [{ user: { name: "asc" } }, { id: "asc" }],
      ...pageArgs(params),
    }),
    db.membership.count({ where }),
  ]);
  return { rows, total };
}

export const getMember = ({ companyId }: Ctx, id: string) =>
  db.membership.findFirst({
    where: { id, companyId },
    select: {
      id: true,
      userId: true,
      roleId: true,
      active: true,
      user: { select: { name: true, email: true } },
    },
  });

export async function listRoles({ companyId }: Ctx, params: ListParams) {
  const where = { companyId, name: contains(params.q) };
  const [rows, total] = await Promise.all([
    db.role.findMany({
      where,
      include: { _count: { select: { memberships: true } } },
      orderBy: { name: "asc" },
      ...pageArgs(params),
    }),
    db.role.count({ where }),
  ]);
  return { rows, total };
}

export const getRole = ({ companyId }: Ctx, id: string) =>
  db.role.findFirst({ where: { id, companyId } });

export const roleOptions = async ({ companyId }: Ctx) =>
  (await db.role.findMany({ where: { companyId }, orderBy: { name: "asc" } })).map((r) => ({
    value: r.id,
    label: r.name,
  }));

/** Usuarios activos para elegir en otros módulos; `current` se incluye aunque ya no lo esté. */
export const memberOptions = async ({ companyId }: Ctx, ...current: string[]) =>
  (
    await db.membership.findMany({
      where: { companyId, OR: [{ active: true }, { id: { in: current } }] },
      select: { id: true, user: { select: { name: true } } },
      orderBy: { user: { name: "asc" } },
    })
  ).map((m) => ({ value: m.id, label: m.user.name }));

/** El acceso de quien usa el sistema, para proponerlo como vendedor y como quien atendió. */
export const myMembershipId = async ({ companyId, userId }: Ctx) =>
  (await db.membership.findUniqueOrThrow({ where: { userId_companyId: { userId, companyId } } })).id;

export async function listAudit({ companyId }: Ctx, params: ListParams) {
  const where = {
    companyId,
    OR: [{ entity: contains(params.q) }, { user: { name: contains(params.q) } }],
  };
  const [rows, total] = await Promise.all([
    db.auditLog.findMany({
      where,
      include: { user: { select: { name: true } } },
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      ...pageArgs(params),
    }),
    db.auditLog.count({ where }),
  ]);
  return { rows, total };
}

export async function listCustomFields({ companyId }: Ctx, params: ListParams) {
  const { q, filters } = params;
  const where = {
    companyId,
    active: filters.estado !== "archivados",
    label: contains(q),
    ...(filters.lugar === "contactos" && { entity: "CONTACT" as const }),
    ...(filters.lugar === "productos" && { entity: "PRODUCT" as const }),
  };
  const [rows, total] = await Promise.all([
    db.customField.findMany({
      where,
      orderBy: [{ entity: "asc" }, { position: "asc" }, { label: "asc" }],
      ...pageArgs(params),
    }),
    db.customField.count({ where }),
  ]);
  return { rows, total };
}

/** Campo con la forma que espera el formulario. */
export async function getCustomField(
  { companyId }: Ctx,
  id: string,
): Promise<CustomFieldValues | null> {
  const f = await db.customField.findFirst({ where: { id, companyId } });
  return (
    f && {
      entity: f.entity,
      label: f.label,
      type: f.type,
      options: f.options.map((value) => ({ value })),
      required: f.required,
      position: String(f.position),
      active: f.active,
    }
  );
}
