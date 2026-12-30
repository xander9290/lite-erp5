import "server-only";
import { cache } from "react";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { auth } from "./auth";
import { db } from "./db";
import { can, type Permission } from "./permissions";

/** Lo mínimo que un servicio necesita saber de quien lo llama. */
export type Ctx = { userId: string; companyId: string; permissions: string[] };

export const getSession = cache(async () => auth.api.getSession({ headers: await headers() }));

/** Sesión, empresa activa y permisos, leídos de la base en cada petición. */
export const getContext = cache(async () => {
  const session = await getSession();
  if (!session) return null;
  const memberships = await db.membership.findMany({
    where: { userId: session.user.id, active: true },
    include: { company: true, role: true },
    orderBy: { company: { name: "asc" } },
  });
  const current =
    memberships.find((m) => m.companyId === session.session.companyId) ?? memberships[0];
  if (!current) return null;
  return {
    userId: session.user.id,
    companyId: current.companyId,
    permissions: current.role.permissions,
    user: session.user,
    company: current.company,
    companies: memberships.map((m) => m.company),
  };
});

/** Para páginas: redirige sin sesión o empresa, y da 404 sin permiso. */
export async function pageContext(...needed: Permission[]) {
  const ctx = await getContext();
  if (!ctx) redirect((await getSession()) ? "/sin-acceso" : "/login");
  if (!can(ctx.permissions, ...needed)) notFound();
  return ctx;
}
