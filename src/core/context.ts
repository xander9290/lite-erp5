import "server-only";
import { cache } from "react";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { auth } from "./auth";
import { db } from "./db";
import { can, type Permission } from "./permissions";

/** Lo mínimo que un servicio necesita saber de quien lo llama. */
export type Ctx = {
  userId: string;
  companyId: string;
  /** Sucursal activa: ahí nacen los documentos. */
  branchId: string;
  /** Todas en las que trabaja. */
  branchIds: string[];
  /** Trabaja en toda la empresa: también consulta las archivadas. */
  allBranches: boolean;
  permissions: string[];
};

export const getSession = cache(async () => auth.api.getSession({ headers: await headers() }));

/** Sesión, empresa y sucursal activas y permisos, leídos de la base en cada petición. */
export const getContext = cache(async () => {
  const session = await getSession();
  if (!session) return null;
  const active = { where: { active: true }, orderBy: { name: "asc" as const } };
  const found = await db.membership.findMany({
    where: { userId: session.user.id, active: true },
    include: { company: { include: { branches: active } }, role: true, branches: active },
    orderBy: { company: { name: "asc" } },
  });
  // Sin una sucursal donde trabajar no hay acceso a la empresa.
  const memberships = found
    .map((m) => ({ ...m, branches: m.allBranches ? m.company.branches : m.branches }))
    .filter((m) => m.branches.length);
  const current =
    memberships.find((m) => m.companyId === session.session.companyId) ?? memberships[0];
  if (!current) return null;
  const { branches } = current;
  return {
    userId: session.user.id,
    companyId: current.companyId,
    branchId: (branches.find((b) => b.id === session.session.branchId) ?? branches[0]).id,
    branchIds: branches.map((b) => b.id),
    allBranches: current.allBranches,
    branches,
    permissions: current.role.permissions,
    user: session.user,
    company: current.company,
    companies: memberships.map((m) => ({ ...m.company, permissions: m.role.permissions })),
  };
});

/** Para páginas: redirige sin sesión o empresa, y da 404 sin permiso. */
export async function pageContext(...needed: Permission[]) {
  const ctx = await getContext();
  if (!ctx) redirect((await getSession()) ? "/sin-acceso" : "/login");
  if (!can(ctx.permissions, ...needed)) notFound();
  return ctx;
}
