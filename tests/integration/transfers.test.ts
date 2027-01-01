import { beforeEach, expect, test } from "vitest";
import type { Ctx } from "@/core/context";
import { db } from "@/core/db";
import * as admin from "@/modules/admin/service";
import * as queries from "@/modules/inventory/queries";
import { documentSchema, warehouseSchema, type DocumentValues } from "@/modules/inventory/schemas";
import * as inventory from "@/modules/inventory/service";
import { newCompany } from "./helpers";

let a: Ctx;
/** Quien solo trabaja en la sucursal que recibe. */
let north: Ctx;
let main: string;
let far: string;

const warehouse = (branchId: string, changes = {}) =>
  warehouseSchema.parse({
    name: "Bodega norte",
    branchId,
    pickSteps: "1",
    usesLocations: false,
    locations: [],
    allowNegative: false,
    active: true,
    ...changes,
  });

beforeEach(async () => {
  a = await newCompany();
  const { companyId } = a;
  main = (await db.warehouse.findFirstOrThrow({ where: { companyId } })).id;
  const branch = { name: "Norte", code: "NTE", address: "", state: null, zip: null, active: true };
  const { id: branchId } = await admin.saveBranch(a, null, branch);
  north = { ...a, branchId, branchIds: [branchId] };
  far = (await inventory.saveWarehouse(a, null, warehouse(branchId))).id;
});

let count = 0;
async function newProduct(tracking: "NONE" | "SERIAL" = "NONE") {
  const { companyId } = a;
  const { id: unitId } = await db.unit.findFirstOrThrow({ where: { companyId, name: "Pieza" } });
  const sku = `T${++count}`;
  const data = { companyId, sku, name: `Prod ${sku}`, type: "GOOD" as const, unitId, tracking };
  return (await db.product.create({ data })).id;
}

type Line = Partial<DocumentValues["lines"][number]>;
async function post(ctx: Ctx, type: DocumentValues["type"], warehouseId: string, lines: Line[]) {
  const input = documentSchema.parse({
    type,
    warehouseId,
    toWarehouseId: type === "TRANSFER" ? far : "",
    reason: "Prueba",
    lines: lines.map((l) => ({
      productId: "",
      productLabel: "",
      quantity: "1",
      lotCode: "",
      expiresAt: "",
      unitCost: "",
      locationId: "",
      toLocationId: "",
      ...l,
    })),
  });
  const { id } = await inventory.saveDocument(ctx, null, input);
  await inventory.confirmDocument(ctx, id, true);
  return id;
}

const receive = (id: string, quantities: string[], confirmed = false, ctx = north) =>
  queries.getDocument({ ...a, allBranches: true }, id).then((d) =>
    inventory.receiveTransfer(
      ctx,
      id,
      {
        lines: quantities.map((quantity, i) => ({
          key: d!.pending[i]?.key ?? "x",
          quantity,
          locationId: "",
        })),
      },
      confirmed,
    ),
  );

const stock = async (productId: string) =>
  Promise.all(
    [main, far].map(
      async (warehouseId) =>
        (
          await db.stockMove.aggregate({
            where: { productId, warehouseId },
            _sum: { quantity: true },
          })
        )._sum.quantity?.toNumber() ?? 0,
    ),
  );
const status = async (id: string) =>
  (await db.stockDocument.findUniqueOrThrow({ where: { id } })).status;
const cost = async (id: string) =>
  (await db.product.findUniqueOrThrow({ where: { id } })).cost.toNumber();

test("a otra sucursal sale primero y entra cuando allá lo reciben", async () => {
  const p = await newProduct();
  await post(a, "IN", main, [{ productId: p, quantity: "10", unitCost: "10" }]);
  const id = await post(a, "TRANSFER", main, [
    { productId: p, quantity: "4" },
    { productId: p, quantity: "2" },
  ]);
  expect(await status(id)).toBe("SENT");
  expect(await stock(p)).toEqual([4, 0]);
  expect(await queries.countIncoming(north)).toBe(1);
  expect(await queries.countIncoming(a)).toBe(0);
  const list = (ctx: Ctx) =>
    queries.listDocuments(ctx, { q: "", page: 1, filters: { estado: "recibir" } });
  expect((await list(north)).rows.map((d) => d.id)).toEqual([id]);
  expect((await list(a)).total).toBe(0);

  // Se ve en camino y sigue contando en el valor.
  const detail = (await queries.getProductStock(a, p))!;
  expect(detail).toMatchObject({
    transit: "6 pza",
    total: { quantity: "4 pza" },
    value: "$100.00",
  });
  const { rows } = await queries.listStock(a, {
    q: "",
    page: 1,
    filters: { estado: "transito" },
    sort: "transito",
  });
  expect(rows.map((r) => [r.warehouse, r.quantity, r.transit])).toEqual([
    ["Bodega norte", "0 pza", "6 pza"],
  ]);

  await expect(receive(id, ["6"], true, a)).rejects.toThrow("donde no trabajas");
  await receive(id, ["6"]);
  expect(await status(id)).toBe("CONFIRMED");
  expect(await stock(p)).toEqual([4, 6]);
  expect(await cost(p)).toBe(10);
  await expect(receive(id, ["1"], true)).rejects.toThrow("no está en tránsito");
  await expect(inventory.cancelDocument(a, id, true)).rejects.toThrow("ya lo recibió");
});

test("lo que va en camino cuenta en el costo promedio", async () => {
  const p = await newProduct();
  await post(a, "IN", main, [{ productId: p, quantity: "10", unitCost: "10" }]);
  const id = await post(a, "TRANSFER", main, [{ productId: p, quantity: "10" }]);
  // 10 en camino a $10 y 10 nuevas a $20.
  await post(a, "IN", main, [{ productId: p, quantity: "10", unitCost: "20" }]);
  expect(await cost(p)).toBe(15);
  await receive(id, ["10"]);
  expect(await cost(p)).toBe(15);
  expect(await stock(p)).toEqual([10, 10]);
});

test("lo que falta sigue en camino, y cerrar lo regresa a donde salió", async () => {
  const [p, q] = [await newProduct(), await newProduct()];
  await post(a, "IN", main, [
    { productId: p, quantity: "10", unitCost: "1" },
    { productId: q, quantity: "3", unitCost: "1" },
  ]);
  const id = await post(a, "TRANSFER", main, [
    { productId: p, quantity: "10" },
    { productId: q, quantity: "3" },
  ]);
  await expect(receive(id, ["11"])).rejects.toThrow("faltan por recibir 10 pza");
  // Sumadas, dos líneas del mismo producto tampoco pueden pasarse.
  const twice = (await queries.getDocument(a, id))!.pending[0].key;
  const line = (quantity: string) => ({ key: twice, quantity, locationId: "" });
  await expect(
    inventory.receiveTransfer(north, id, { lines: [line("6"), line("6")] }, true),
  ).rejects.toThrow("faltan por recibir 4 pza");
  await expect(receive(id, ["8"])).rejects.toThrow(/Falta por llegar: 2 pza de .*, 3 pza de/);
  expect(await stock(p)).toEqual([0, 0]);

  await receive(id, ["7"], true);
  await receive(id, ["1"], true);
  expect(await status(id)).toBe("SENT");
  expect(await stock(p)).toEqual([0, 8]);
  await expect(inventory.cancelDocument(north, id, true)).rejects.toThrow("donde no trabajas");
  await expect(inventory.cancelDocument(a, id)).rejects.toThrow("Regresará a la existencia");
  await inventory.cancelDocument(a, id, true);
  expect(await status(id)).toBe("CONFIRMED");
  expect([await stock(p), await stock(q)]).toEqual([
    [2, 8],
    [3, 0],
  ]);
  expect((await queries.getProductStock(a, p))!.transit).toBe("");
});

test("si nada ha llegado, cancelar el envío regresa todo", async () => {
  const p = await newProduct();
  await post(a, "IN", main, [{ productId: p, quantity: "5", unitCost: "10" }]);
  const id = await post(a, "TRANSFER", main, [{ productId: p, quantity: "5" }]);
  const archive = (branchId: string, id: string) =>
    inventory.saveWarehouse(a, id, warehouse(branchId, { name: "X", active: false }));
  await expect(archive(a.branchId, main)).rejects.toThrow("en tránsito");
  await expect(archive(north.branchId, far)).rejects.toThrow("en tránsito");
  await inventory.cancelDocument(a, id, true);
  expect(await status(id)).toBe("CANCELLED");
  expect(await stock(p)).toEqual([5, 0]);
  expect(await cost(p)).toBe(10);
  await expect(receive(id, ["5"], true)).rejects.toThrow("no está en tránsito");
});

test("una serie en camino no se puede volver a registrar", async () => {
  const p = await newProduct("SERIAL");
  await post(a, "IN", main, [{ productId: p, lotCode: "S1", unitCost: "10" }]);
  const id = await post(a, "TRANSFER", main, [{ productId: p, lotCode: "S1" }]);
  await expect(
    post(north, "IN", far, [{ productId: p, lotCode: "S1", unitCost: "10" }]),
  ).rejects.toThrow("ya está en existencia");
  await receive(id, ["1"]);
  expect(await stock(p)).toEqual([0, 1]);
});

test("dos recepciones a la vez no duplican la mercancía", async () => {
  const p = await newProduct();
  await post(a, "IN", main, [{ productId: p, quantity: "5", unitCost: "10" }]);
  const id = await post(a, "TRANSFER", main, [{ productId: p, quantity: "5" }]);
  const results = await Promise.allSettled([
    receive(id, ["5"], true),
    receive(id, ["5"], true),
    inventory.cancelDocument(a, id, true),
  ]);
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  const [here, there] = await stock(p);
  expect(here + there).toBe(5);
});

test("lo que viene en camino cuenta para el mínimo, pero no para vender", async () => {
  const p = await newProduct();
  await db.stockMinimum.create({
    data: { companyId: a.companyId, productId: p, warehouseId: far, minimum: 8 },
  });
  await post(a, "IN", main, [{ productId: p, quantity: "5", unitCost: "10" }]);
  await post(a, "TRANSFER", main, [{ productId: p, quantity: "5" }]);
  const [{ missing }] = await queries.belowMinimum(a, far);
  expect(missing.toNumber()).toBe(3);
  expect(await queries.availableStock(a, [p])).toEqual([]);
});
