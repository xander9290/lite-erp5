"use server";
import { z } from "zod";
import { action } from "@/core/action";
import { getContext, getSession } from "@/core/context";
import { db } from "@/core/db";
import { UserError } from "@/core/errors";
import { can } from "@/core/permissions";
import { recordHistory } from "./queries";
import {
  branchSchema,
  customFieldSchema,
  companySchema,
  memberSchema,
  newUserSchema,
  roleSchema,
} from "./schemas";
import * as service from "./service";

const id = z.string().min(1);

async function activate(data: { companyId: string } | { branchId: string }) {
  const session = await getSession();
  await db.session.update({ where: { id: session!.session.id }, data });
}

export const switchCompany = action(null, id, async (ctx, companyId) => {
  if (!ctx.companies.some((c) => c.id === companyId)) throw new UserError("La empresa no existe.");
  await activate({ companyId });
});

export const switchBranch = action(null, id, async (ctx, branchId) => {
  if (!ctx.branchIds.includes(branchId)) throw new UserError("La sucursal no existe.");
  await activate({ branchId });
});

export const saveBranch = action(
  "company.write",
  z.object({ id: id.nullable(), values: branchSchema }),
  (ctx, { id, values }) => service.saveBranch(ctx, id, values),
);

export const createCompany = action(null, companySchema, async (ctx, input) =>
  activate({ companyId: (await service.createCompany(ctx.userId, input)).id }),
);

export const updateCompany = action("company.write", companySchema, service.updateCompany);

export const createRole = action("role.write", roleSchema, (ctx, input) =>
  service.saveRole(ctx, null, input),
);

export const updateRole = action("role.write", roleSchema.extend({ id }), (ctx, { id, ...input }) =>
  service.saveRole(ctx, id, input),
);

export const createUser = action("user.write", newUserSchema, service.createUser);

export const updateMember = action(
  "user.write",
  z.object({ id, values: memberSchema }),
  (ctx, { id, values }) => service.updateMember(ctx, id, values),
);

export const saveCustomField = action(
  "customField.write",
  z.object({ id: id.nullable(), values: customFieldSchema }),
  (ctx, { id, values }) => service.saveCustomField(ctx, id, values),
);

export async function findHistory(entity: string, entityId: string) {
  const ctx = await getContext();
  return ctx && can(ctx.permissions, "audit.read")
    ? recordHistory(ctx, String(entity), String(entityId))
    : [];
}
