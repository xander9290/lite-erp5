import "server-only";
import { hashPassword } from "better-auth/crypto";
import { audit } from "@/core/audit";
import type { Ctx } from "@/core/context";
import { db, type Tx } from "@/core/db";
import { UserError } from "@/core/errors";
import { can } from "@/core/permissions";
import { createContactDefaults } from "@/modules/contacts";
import { createDefaultWarehouse } from "@/modules/inventory";
import { createProductDefaults } from "@/modules/products";
import type {
  CompanyInput,
  CustomFieldInput,
  MemberInput,
  NewCompanyInput,
  NewUserInput,
  RoleInput,
} from "./schemas";

/** Nadie puede conceder ni modificar permisos que no tiene. */
function assertCovers(ctx: Ctx, permissions: string[]) {
  if (!can(ctx.permissions, ...permissions))
    throw new UserError("No puedes gestionar permisos que tú no tienes.");
}

async function grantableRole(tx: Tx, ctx: Ctx, roleId: string) {
  const role = await tx.role.findFirst({ where: { id: roleId, companyId: ctx.companyId } });
  if (!role) throw new UserError("El rol no existe.");
  assertCovers(ctx, role.permissions);
  return role;
}

export function createCompany(userId: string, input: NewCompanyInput) {
  return db.$transaction(async (tx) => {
    const user = await tx.user.findUniqueOrThrow({ where: { id: userId } });
    if (!user.isAdmin) throw new UserError("Solo un administrador del sistema crea empresas.");
    const company = await tx.company.create({
      data: { ...input, taxId: input.taxId || null },
    });
    const role = await tx.role.create({
      data: { companyId: company.id, name: "Administrador", permissions: ["*"] },
    });
    await tx.membership.create({ data: { userId, companyId: company.id, roleId: role.id } });
    await createContactDefaults(tx, company.id);
    await createProductDefaults(tx, company.id);
    await createDefaultWarehouse(tx, company.id);
    await audit(tx, { userId, companyId: company.id }, "create", "company", company.id, input);
    return company;
  });
}

export function updateCompany(ctx: Ctx, input: CompanyInput) {
  return db.$transaction(async (tx) => {
    await tx.company.update({
      where: { id: ctx.companyId },
      data: { ...input, taxId: input.taxId || null },
    });
    await audit(tx, ctx, "update", "company", ctx.companyId, input);
  });
}

export function saveRole(ctx: Ctx, id: string | null, input: RoleInput) {
  return db.$transaction(async (tx) => {
    assertCovers(ctx, input.permissions);
    if (id) {
      const role = await grantableRole(tx, ctx, id);
      if (role.permissions.includes("*"))
        throw new UserError("El rol de administrador no se puede editar.");
    }
    const role = id
      ? await tx.role.update({ where: { id, companyId: ctx.companyId }, data: input })
      : await tx.role.create({ data: { ...input, companyId: ctx.companyId } });
    await audit(tx, ctx, id ? "update" : "create", "role", role.id, input);
    return role;
  });
}

/** Si el correo ya existe en otra empresa, solo se le da acceso a esta. */
export async function createUser(ctx: Ctx, input: NewUserInput) {
  const password = await hashPassword(input.password);
  return db.$transaction(async (tx) => {
    await grantableRole(tx, ctx, input.roleId);
    let user = await tx.user.findUnique({ where: { email: input.email } });
    if (!user) {
      user = await tx.user.create({ data: { name: input.name, email: input.email } });
      await tx.account.create({
        data: { userId: user.id, accountId: user.id, providerId: "credential", password },
      });
    }
    const member = await tx.membership.create({
      data: { userId: user.id, companyId: ctx.companyId, roleId: input.roleId },
    });
    await audit(tx, ctx, "create", "user", user.id, { email: user.email, roleId: input.roleId });
    return member;
  });
}

export function updateMember(ctx: Ctx, id: string, input: MemberInput) {
  return db.$transaction(async (tx) => {
    const member = await tx.membership.findFirst({
      where: { id, companyId: ctx.companyId },
      include: { role: true },
    });
    if (!member) throw new UserError("El usuario no existe.");
    // También garantiza que la empresa conserve al menos un administrador.
    if (member.userId === ctx.userId) throw new UserError("No puedes cambiar tu propio acceso.");
    assertCovers(ctx, member.role.permissions);
    await grantableRole(tx, ctx, input.roleId);
    await tx.membership.update({ where: { id, companyId: ctx.companyId }, data: input });
    await audit(tx, ctx, "update", "user", member.userId, input);
  });
}

/** Tipo y lugar no cambian después de crearlo: los valores guardados dejarían de tener sentido. */
export function saveCustomField(ctx: Ctx, id: string | null, input: CustomFieldInput) {
  const { companyId } = ctx;
  return db.$transaction(async (tx) => {
    const current = id && (await tx.customField.findFirst({ where: { id, companyId } }));
    if (id && !current) throw new UserError("El campo no existe.");
    const { entity, type } = current || input;
    const options = type === "SELECT" ? input.options.map((o) => o.value) : [];
    if (type === "SELECT" && !options.length) throw new UserError("Agrega al menos una opción.");
    const last = await tx.customField.aggregate({
      where: { companyId, entity },
      _max: { position: true },
    });
    const data = {
      entity,
      type,
      options,
      label: input.label,
      required: input.required,
      active: input.active,
      position: input.position ? Number(input.position) : (last._max.position ?? 0) + 1,
    };
    const field = id
      ? await tx.customField.update({ where: { id, companyId }, data })
      : await tx.customField.create({ data: { ...data, companyId } });
    await audit(tx, ctx, id ? "update" : "create", "customField", field.id, data);
    return field;
  });
}
