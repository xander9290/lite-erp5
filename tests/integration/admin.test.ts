import { randomUUID } from "node:crypto";
import { beforeEach, expect, test } from "vitest";
import type { Ctx } from "@/core/context";
import { db } from "@/core/db";
import { nextFolio } from "@/core/sequence";
import * as service from "@/modules/admin/service";
import { listMembers } from "@/modules/admin/queries";
import { newCompany } from "./helpers";

const everywhere = { allBranches: true, branchIds: [] };
const newUser = (roleId: string, email = `${randomUUID()}@example.test`) => ({
  name: "Ana",
  email,
  password: "contraseña-larga",
  roleId,
  ...everywhere,
});

let a: Ctx;
let b: Ctx;
beforeEach(async () => {
  [a, b] = await Promise.all([newCompany(), newCompany()]);
});

test("solo un administrador del sistema crea empresas", async () => {
  const user = await db.user.create({
    data: { name: "Ana", email: `${randomUUID()}@example.test` },
  });
  await expect(
    service.createCompany(user.id, { name: "X", code: "X1", taxId: "" }),
  ).rejects.toThrow("administrador del sistema");
});

test("una empresa no ve ni modifica datos de otra", async () => {
  const role = await service.saveRole(b, null, { name: "Ventas", permissions: ["user.read"] });
  const member = await service.createUser(b, newUser(role.id));

  await expect(
    service.saveRole(a, role.id, { name: "Robado", permissions: ["user.read"] }),
  ).rejects.toThrow("no existe");
  await expect(service.createUser(a, newUser(role.id))).rejects.toThrow("no existe");
  await expect(
    service.updateMember(a, member.id, { roleId: role.id, active: false, ...everywhere }),
  ).rejects.toThrow("no existe");
  expect((await listMembers(a, { q: "", page: 1, filters: {} })).total).toBe(1);
});

test("la base impide asignar un rol de otra empresa", async () => {
  const role = await service.saveRole(b, null, { name: "Ventas", permissions: ["user.read"] });
  await expect(
    db.membership.updateMany({ where: { companyId: a.companyId }, data: { roleId: role.id } }),
  ).rejects.toThrow();
});

test("nadie concede ni modifica permisos que no tiene", async () => {
  const admin = await db.role.findFirstOrThrow({ where: { companyId: a.companyId } });
  const owner = await db.membership.findFirstOrThrow({ where: { companyId: a.companyId } });
  const role = await service.saveRole(a, null, {
    name: "RH",
    permissions: ["user.write", "role.write"],
  });
  const member = await service.createUser(a, newUser(role.id));
  const limited = { ...a, userId: member.userId, permissions: role.permissions };

  await expect(service.createUser(limited, newUser(admin.id))).rejects.toThrow("no tienes");
  await expect(
    service.saveRole(limited, role.id, { name: "RH", permissions: ["audit.read"] }),
  ).rejects.toThrow("no tienes");
  await expect(
    service.updateMember(limited, owner.id, { roleId: role.id, active: false, ...everywhere }),
  ).rejects.toThrow("no tienes");
  await expect(
    service.updateMember(limited, member.id, { roleId: role.id, active: true, ...everywhere }),
  ).rejects.toThrow("tu propio acceso");
});

test("un correo existente se agrega a la empresa sin cambiar su contraseña", async () => {
  const [roleA, roleB] = await Promise.all(
    [a, b].map((c) => db.role.findFirstOrThrow({ where: { companyId: c.companyId } })),
  );
  const first = await service.createUser(a, newUser(roleA.id, `${randomUUID()}@example.test`));
  const user = await db.user.findUniqueOrThrow({ where: { id: first.userId } });
  const before = await db.account.findMany({ where: { userId: user.id } });

  const second = await service.createUser(b, {
    ...newUser(roleB.id, user.email),
    password: "otra-contraseña",
  });
  expect(second.userId).toBe(user.id);
  expect(await db.account.findMany({ where: { userId: user.id } })).toEqual(before);
});

test("la auditoría no guarda contraseñas", async () => {
  const role = await db.role.findFirstOrThrow({ where: { companyId: a.companyId } });
  await service.createUser(a, newUser(role.id));
  const logs = await db.auditLog.findMany({ where: { companyId: a.companyId } });
  expect(logs.map((l) => l.entity).sort()).toEqual(["company", "user"]);
  expect(JSON.stringify(logs)).not.toContain("contraseña-larga");
});

test("los folios simultáneos no se repiten ni dejan huecos", async () => {
  const next = () => db.$transaction((tx) => nextFolio(tx, a.companyId, "order", "PED-"));
  await expect(
    db.$transaction(async (tx) => {
      await nextFolio(tx, a.companyId, "order", "PED-");
      throw new Error("cancelado");
    }),
  ).rejects.toThrow("cancelado");
  const folios = await Promise.all(Array.from({ length: 8 }, next));
  expect(folios.sort()).toEqual(Array.from({ length: 8 }, (_, i) => `PED-0000${i + 1}`));
});
