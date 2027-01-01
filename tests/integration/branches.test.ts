import { randomUUID } from "node:crypto";
import { beforeEach, expect, test } from "vitest";
import type { Ctx } from "@/core/context";
import { db } from "@/core/db";
import { documentFolio } from "@/core/sequence";
import { memberSchema } from "@/modules/admin/schemas";
import * as admin from "@/modules/admin/service";
import { getOrder, listOrders } from "@/modules/distribution/queries";
import { pickOrder, undoCheck, undoPick } from "@/modules/distribution/service";
import {
  getDocument,
  listDocuments,
  listMoves,
  warehouseOptions,
} from "@/modules/inventory/queries";
import { documentSchema } from "@/modules/inventory/schemas";
import * as inventory from "@/modules/inventory/service";
import { countPurchases, getPurchase, listPurchases } from "@/modules/purchases/queries";
import { countSales, getSale, listSales } from "@/modules/sales/queries";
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

test("cada sucursal ve lo suyo; lo de otra, solo quien cobra, factura o trabaja en todas", async () => {
  const customer = await db.contact.create({
    data: { companyId: a.companyId, name: "Cliente", isCustomer: true },
  });
  const supplier = await db.contact.create({
    data: { companyId: a.companyId, name: "Proveedor", isSupplier: true },
  });
  const member = await db.membership.findFirstOrThrow({ where: { companyId: a.companyId } });
  const sell = (warehouseId: string) =>
    db.sale.create({
      data: {
        companyId: a.companyId,
        folio: randomUUID(),
        customerId: customer.id,
        customerName: "Cliente",
        warehouseId,
        salespersonId: member.id,
        attendedById: member.id,
        date: new Date("2026-12-31"),
        subtotal: 10,
        total: 10,
        status: "CONFIRMED",
        stage: "TO_PICK",
        pickSteps: 3,
        balance: 10,
      },
    });
  const buy = (warehouseId: string) =>
    db.purchase.create({
      data: {
        companyId: a.companyId,
        folio: randomUUID(),
        supplierId: supplier.id,
        supplierName: "Proveedor",
        warehouseId,
        buyerId: member.id,
        date: new Date("2026-12-31"),
        subtotal: 10,
        total: 10,
      },
    });
  const [mine, theirs] = [await sell(main), await sell(far)];
  const [myBuy, theirBuy] = [await buy(main), await buy(far)];
  const local = { ...a, permissions: ["sale.read", "purchase.read", "stock.read"] };
  const owner = { ...local, allBranches: true };

  const ids = async (ctx: Ctx, sucursal = "") => {
    const params = { q: "", page: 1, filters: { sucursal, etapa: "todos" } };
    const [sales, orders, purchases] = await Promise.all([
      listSales(ctx, params),
      listOrders(ctx, params),
      listPurchases(ctx, params),
    ]);
    expect(orders.rows.map((o) => o.id).sort()).toEqual(sales.rows.map((s) => s.id).sort());
    return [sales.rows, purchases.rows].map((rows) => rows.map((r) => r.id).sort());
  };
  const both = [[mine.id, theirs.id].sort(), [myBuy.id, theirBuy.id].sort()];
  expect(await ids(local)).toEqual([[mine.id], [myBuy.id]]);
  // Pedir otra por la dirección no la muestra.
  expect(await ids(local, north.branchId)).toEqual([[mine.id], [myBuy.id]]);
  expect(await ids(local, "todas")).toEqual([[mine.id], [myBuy.id]]);
  expect(await ids(north)).toEqual([[theirs.id], [theirBuy.id]]);
  expect(await ids(owner)).toEqual([[mine.id], [myBuy.id]]);
  expect(await ids(owner, "todas")).toEqual(both);
  expect(await countSales(local, { customerId: customer.id })).toBe(1);
  expect(await countPurchases(local, { supplierId: supplier.id })).toBe(1);
  // Por cobrar es de toda la empresa.
  const open = await listSales(local, { q: "", page: 1, filters: {} }, true);
  expect(open.total).toBe(2);

  expect(await getSale(local, mine.id)).not.toBeNull();
  expect(await getSale(local, theirs.id)).toBeNull();
  expect(await getOrder(local, theirs.id)).toBeNull();
  expect(await getPurchase(local, theirBuy.id)).toBeNull();
  const clerk = {
    ...local,
    permissions: ["sale.read", "saleInvoice.read", "supplierInvoice.read"],
  };
  expect(await getSale(clerk, theirs.id)).not.toBeNull();
  expect(await getPurchase(clerk, theirBuy.id)).not.toBeNull();
  // El pedido no es de la cobranza.
  expect(await getOrder(clerk, theirs.id)).toBeNull();
  expect(await getSale(owner, theirs.id)).not.toBeNull();

  await expect(pickOrder(a, theirs.id)).rejects.toThrow("donde no trabajas");
  await expect(undoPick(a, theirs.id, true)).rejects.toThrow("donde no trabajas");
  await expect(undoCheck(a, theirs.id, true)).rejects.toThrow("donde no trabajas");
});

test("los movimientos se ven por sucursal y un traspaso, en las dos", async () => {
  const entry = await inventory.saveDocument(a, null, move(main));
  await inventory.confirmDocument(a, entry.id, true);
  const theirs = await inventory.saveDocument(north, null, move(far));
  const transfer = await inventory.saveDocument(a, null, move(main, far));
  await inventory.confirmDocument(a, transfer.id, true);
  const local = { ...a, permissions: ["stock.read"] };
  const other = { ...local, branchId: north.branchId, branchIds: [north.branchId] };
  const list = async (ctx: Ctx, sucursal = "") =>
    (await listDocuments(ctx, { q: "", page: 1, filters: { sucursal } })).rows
      .map((d) => d.id)
      .sort();
  expect(await list(local)).toEqual([entry.id, transfer.id].sort());
  expect(await list(other)).toEqual([theirs.id, transfer.id].sort());
  expect(await list({ ...local, allBranches: true }, "todas")).toHaveLength(3);
  expect(await getDocument(local, theirs.id)).toBeNull();
  expect(await getDocument({ ...local, allBranches: true }, theirs.id)).not.toBeNull();
  expect(await getDocument(other, transfer.id)).not.toBeNull();
  // El historial del producto es de toda la empresa, pero no todo se abre.
  const moves = (await listMoves(other, product, { q: "", page: 1, filters: {} })).rows;
  expect(moves.map((m) => [m.documentId, m.canOpen])).toEqual([
    [transfer.id, true],
    [transfer.id, true],
    [entry.id, false],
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
