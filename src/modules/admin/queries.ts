import "server-only";
import type { Ctx } from "@/core/context";
import { db } from "@/core/db";
import { contains, inDays, matching, pageArgs, type ListParams } from "@/core/list";
import { formatDateTime } from "@/core/dates";
import { history } from "./history";
import type { BranchValues, CustomFieldValues } from "./schemas";

export async function listMembers({ companyId }: Ctx, params: ListParams) {
  const where = {
    companyId,
    user: matching(params, (q) => [{ name: contains(q) }, { email: contains(q) }]),
  };
  const [rows, total] = await Promise.all([
    db.membership.findMany({
      where,
      select: {
        id: true,
        active: true,
        allBranches: true,
        branches: { select: { name: true }, orderBy: { name: "asc" } },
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
      allBranches: true,
      branches: { select: { id: true } },
      user: { select: { name: true, email: true } },
    },
  });

export async function listBranches({ companyId }: Ctx, params: ListParams) {
  const { filters } = params;
  const where = {
    companyId,
    active: filters.estado !== "archivadas",
    ...matching(params, (q) => [{ name: contains(q) }, { code: contains(q) }]),
  };
  const [rows, total] = await Promise.all([
    db.branch.findMany({
      where,
      include: { warehouses: { where: { active: true }, orderBy: { name: "asc" } } },
      orderBy: { name: "asc" },
      ...pageArgs(params),
    }),
    db.branch.count({ where }),
  ]);
  return { rows, total };
}

export async function getBranch({ companyId }: Ctx, id: string): Promise<BranchValues | null> {
  const branch = await db.branch.findFirst({
    where: { id, companyId },
    select: { name: true, code: true, address: true, state: true, zip: true, active: true },
  });
  return branch && { ...branch, state: branch.state ?? "", zip: branch.zip ?? "" };
}

/** Sucursales activas para elegir, más las que `current` ya usa. */
export const branchOptions = async ({ companyId }: Ctx, current: string[] = []) =>
  (
    await db.branch.findMany({
      where: { companyId, OR: [{ active: true }, { id: { in: current } }] },
      orderBy: { name: "asc" },
    })
  ).map((b) => ({ value: b.id, label: b.name }));

/** Filtro para ver todas las sucursales, o la que un enlace pidió en `current`. */
export async function branchFilter(ctx: Ctx, current: string) {
  const branches = await db.branch.findMany({
    where: { companyId: ctx.companyId, id: ctx.allBranches ? undefined : { in: ctx.branchIds } },
  });
  const other = branches.find((b) => b.id === current && b.id !== ctx.branchId);
  if (!other && (!ctx.allBranches || branches.length < 2)) return [];
  return [
    {
      name: "sucursal",
      label: "Sucursal",
      options: [
        { value: "", label: branches.find((b) => b.id === ctx.branchId)!.name },
        ...(other ? [{ value: other.id, label: other.name }] : []),
        ...(ctx.allBranches ? [{ value: "todas", label: "Todas las sucursales" }] : []),
      ],
    },
  ];
}

export async function listRoles({ companyId }: Ctx, params: ListParams) {
  const where = { companyId, ...matching(params, (q) => [{ name: contains(q) }]) };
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
  (await db.membership.findUniqueOrThrow({ where: { userId_companyId: { userId, companyId } } }))
    .id;

export async function listAudit({ companyId }: Ctx, params: ListParams) {
  const where = {
    companyId,
    createdAt: inDays(params),
    ...matching(params, (q) => [{ entity: contains(q) }, { user: { name: contains(q) } }]),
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

/** Qué se hizo con un registro, de lo más reciente a lo más antiguo. */
export async function recordHistory({ companyId }: Ctx, entity: string, entityId: string) {
  const rows = await db.auditLog.findMany({
    where: { companyId, entity, entityId },
    include: { user: { select: { name: true } } },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  rows.reverse();
  // Los datos guardan ids: se busca el nombre de cada uno.
  const text = JSON.stringify(rows.map((r) => r.data));
  const ids = [...new Set(text.match(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/g))];
  const query = { where: { companyId, id: { in: ids } }, select: { id: true, name: true } };
  const [members, fields, ...named] = await Promise.all([
    db.membership.findMany({
      where: query.where,
      select: { id: true, user: { select: { name: true } } },
    }),
    db.customField.findMany({ where: query.where, select: { id: true, label: true } }),
    db.contact.findMany(query),
    db.warehouse.findMany(query),
    db.branch.findMany(query),
    db.category.findMany(query),
    db.prepArea.findMany(query),
    db.unit.findMany(query),
    db.priceList.findMany(query),
    db.paymentTerm.findMany(query),
    db.shippingMethod.findMany(query),
    db.product.findMany(query),
    db.role.findMany(query),
    db.driver.findMany(query),
    db.vehicle.findMany(query),
    db.register.findMany(query),
  ]);
  const names = Object.fromEntries([
    ...members.map((m) => [m.id, m.user.name]),
    ...fields.map((f) => [f.id, f.label]),
    ...named.flat().map((n) => [n.id, n.name]),
  ]);
  return history(rows, names)
    .map((h, i) => ({
      ...h,
      id: rows[i].id,
      user: rows[i].user.name,
      date: formatDateTime(rows[i].createdAt),
    }))
    .reverse();
}

export type RecordHistory = Awaited<ReturnType<typeof recordHistory>>;

export async function listCustomFields({ companyId }: Ctx, params: ListParams) {
  const { filters } = params;
  const where = {
    companyId,
    active: filters.estado !== "archivados",
    ...matching(params, (q) => [{ label: contains(q) }]),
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
