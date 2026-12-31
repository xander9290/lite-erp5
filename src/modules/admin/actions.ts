"use server";
import { z } from "zod";
import { action } from "@/core/action";
import { getContext, getSession } from "@/core/context";
import { db } from "@/core/db";
import { UserError } from "@/core/errors";
import { can } from "@/core/permissions";
import { recordHistory } from "./queries";
import {
  customFieldSchema,
  companySchema,
  memberSchema,
  newUserSchema,
  roleSchema,
} from "./schemas";
import * as service from "./service";

const id = z.string().min(1);

async function activate(companyId: string) {
  const session = await getSession();
  await db.session.update({ where: { id: session!.session.id }, data: { companyId } });
}

export const switchCompany = action(null, id, async (ctx, companyId) => {
  if (!ctx.companies.some((c) => c.id === companyId)) throw new UserError("La empresa no existe.");
  await activate(companyId);
});

export const createCompany = action(null, companySchema, async (ctx, input) =>
  activate((await service.createCompany(ctx.userId, input)).id),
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
  memberSchema.extend({ id }),
  (ctx, { id, ...input }) => service.updateMember(ctx, id, input),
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
