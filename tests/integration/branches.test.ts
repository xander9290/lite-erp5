import { randomUUID } from "node:crypto";
import { beforeEach, expect, test } from "vitest";
import type { Ctx } from "@/core/context";
import { db } from "@/core/db";
import { documentFolio } from "@/core/sequence";
import { memberSchema } from "@/modules/admin/schemas";
import * as admin from "@/modules/admin/service";
import { listDocuments, warehouseOptions } from "@/modules/inventory/queries";
import { documentSchema } from "@/modules/inventory/schemas";
import * as inventory from "@/modules/inventory/service";
import { newCompany } from "./helpers";

let a: Ctx;
/** Quien trabaja en las dos, con la sucursal nueva activa. */
let north: Ctx;
let main: string;
let far: string;
let product: string;

const branch = (changes = {}) => ({
  name: "Norte",
  code: "NTE",
  address: "",
  zip: null,
  active: true,
  ...changes,
});

beforeEach(async () => {
  a = await newCompany();
  const { companyId } = a;
  main = (await db.warehouse.findFirstOrThrow({ where: { companyId } })).id;
  const { id: branchId } = await admin.saveBranch(a, null, branch());
  north = { ...a, branchId, branchIds: [a.branchId, branchId] };
  far = (
    await inventory.saveWarehouse(a, null, {
      name: "Bodega norte",
      branchId,
      pickSteps: 1,
      usesLocations: false,
      locations: [],
      allowNegative: false,
      active: true,
    })
  ).id;
  const { id: unitId } = await db.unit.findFirstOrThrow({ where: { companyId, name: "Pieza" } });
  product = (
    await db.product.create({
      data: { companyId, sku: "P1", name: "Tornillo", type: "GOOD", unitId },
    })
  ).id;
});

const move = (warehouseId: string, toWarehouseId = "") =>
  documentSchema.parse({
    type: toWarehouseId ? "TRANSFER" : "IN",
    warehouseId,
    toWarehouseId,
    reason: "Prueba",
    lines: [
      {
        productId: product,
        productLabel: "",
        quantity: "1",
        lotCode: "",
        expiresAt: "",
        unitCost: "",
        locationId: "",
        toLocationId: "",
      },
    ],
  });

test("cada sucursal numera sus documentos y lo de la empresa va sin sucursal", async () => {
  const first = await inventory.saveDocument(a, null, move(main));
  const second = await inventory.saveDocument(north, null, move(far));
  const folios = await db.stockDocument.findMany({
    where: { id: { in: [first.id, second.id] } },
    orderBy: { folio: "asc" },
  });
  expect(folios.map((d) => d.folio.replace(/^[^-]+-/, ""))).toEqual([
    "MTZ-ENT-00001",
    "NTE-ENT-00001",
  ]);
  expect(await db.$transaction((tx) => documentFolio(tx, a.companyId, "payment", "COB-"))).toMatch(
    /^[^-]+-COB-00001$/,
  );
  const list = (sucursal: string) =>
    listDocuments(a, { q: "", page: 1, filters: { sucursal } }).then((r) => r.total);
  expect([await list(""), await list(north.branchId)]).toEqual([2, 1]);
});

test("se captura en la sucursal activa y solo la mueve quien trabaja en ella", async () => {
  await expect(inventory.saveDocument(a, null, move(far))).rejects.toThrow("otra sucursal");
  const { id } = await inventory.saveDocument(north, null, move(far));
  await expect(inventory.confirmDocument(a, id, true)).rejects.toThrow("donde no trabajas");
  // Un borrador no cambia de sucursal.
  await expect(inventory.saveDocument(north, id, move(main))).rejects.toThrow("misma");
  // Se confirma aunque la activa sea otra.
  await inventory.confirmDocument({ ...north, branchId: a.branchId }, id, true);
  await expect(inventory.cancelDocument(a, id, true)).rejects.toThrow("donde no trabajas");
});

test("un traspaso sale de la propia y entra a cualquiera", async () => {
  const entry = await inventory.saveDocument(a, null, move(main));
  await inventory.confirmDocument(a, entry.id, true);
  const transfer = await inventory.saveDocument(a, null, move(main, far));
  await inventory.confirmDocument(a, transfer.id, true);
  await expect(inventory.saveDocument(a, null, move(far, main))).rejects.toThrow("otra sucursal");

  expect((await warehouseOptions(a, a)).map((w) => w.label)).toEqual(["Almacén principal"]);
  expect((await warehouseOptions(a)).map((w) => w.label)).toEqual([
    "Almacén principal · Matriz",
    "Bodega norte · Norte",
  ]);
});

test("archivar una sucursal pide que no tenga almacenes activos y que quede otra", async () => {
  const archive = (id: string) => admin.saveBranch(a, id, branch({ active: false }));
  await expect(archive(north.branchId)).rejects.toThrow("almacenes activos");
  await inventory.saveWarehouse(a, far, {
    name: "Bodega norte",
    branchId: a.branchId,
    pickSteps: 1,
    usesLocations: false,
    locations: [],
    allowNegative: false,
    active: true,
  });
  await archive(north.branchId);
  await db.warehouse.updateMany({ where: { companyId: a.companyId }, data: { active: false } });
  await expect(archive(a.branchId)).rejects.toThrow("al menos una sucursal");
});

test("un usuario trabaja en las sucursales que se le den, nunca en ninguna", async () => {
  const role = await db.role.findFirstOrThrow({ where: { companyId: a.companyId } });
  const access = { roleId: role.id, active: true, allBranches: false };
  expect(memberSchema.safeParse({ ...access, branchIds: [] }).success).toBe(false);

  const user = (branchIds: string[]) => ({
    name: "Ana",
    email: `${randomUUID()}@example.test`,
    password: "contraseña-larga",
    roleId: role.id,
    allBranches: false,
    branchIds,
  });
  await expect(admin.createUser(a, user([north.branchId]))).rejects.toThrow("tú no trabajas");
  const member = await admin.createUser(north, user([north.branchId]));
  await admin.updateMember(north, member.id, { ...access, branchIds: [a.branchId] });
  const { branches } = await db.membership.findUniqueOrThrow({
    where: { id: member.id },
    include: { branches: true },
  });
  expect(branches.map((b) => b.id)).toEqual([a.branchId]);

  const other = await newCompany();
  await expect(admin.createUser(north, user([other.branchId]))).rejects.toThrow("no existe");
});
