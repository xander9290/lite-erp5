import { beforeEach, expect, test } from "vitest";
import type { Ctx } from "@/core/context";
import { db } from "@/core/db";
import { cancelDocument, saveMinimums } from "@/modules/inventory/service";
import { getProduct } from "@/modules/products/queries";
import { productSchema } from "@/modules/products/schemas";
import { saveProduct } from "@/modules/products/service";
import { proposedCost } from "@/modules/purchases/pricing";
import { getProductLocations } from "@/modules/inventory/queries";
import * as queries from "@/modules/purchases/queries";
import {
  purchaseSchema,
  receiptSchema,
  type PurchaseValues,
  type ReceiptValues,
} from "@/modules/purchases/schemas";
import * as service from "@/modules/purchases/service";
import { newCompany } from "./helpers";

type LineInput = Partial<PurchaseValues["lines"][number]>;
type ReceiptLineInput = Partial<ReceiptValues["lines"][number]>;

let a: Ctx;
let me: string;
let warehouse: string;
let supplier: string;
let product: string;

beforeEach(async () => {
  a = await newCompany();
  const { companyId, userId } = a;
  me = (await db.membership.findFirstOrThrow({ where: { companyId, userId } })).id;
  warehouse = (await db.warehouse.findFirstOrThrow({ where: { companyId } })).id;
  supplier = await newSupplier();
  product = await newProduct();
});

const newSupplier = async () =>
  (
    await db.contact.create({
      data: { companyId: a.companyId, name: "Proveedor", isSupplier: true },
    })
  ).id;

let count = 0;
/** Se compra por pieza o por caja de 12, con IVA. */
async function newProduct(data = {}) {
  const { companyId } = a;
  const { id: unitId } = await db.unit.findFirstOrThrow({ where: { companyId, name: "Pieza" } });
  const tax = await db.tax.findFirstOrThrow({ where: { companyId, isDefault: true } });
  const sku = `C${++count}`;
  const { id } = await db.product.create({
    data: { companyId, sku, name: `Prod ${sku}`, type: "GOOD", unitId, ...data },
  });
  await db.productTax.create({ data: { companyId, productId: id, taxId: tax.id } });
  await db.productUnit.create({ data: { companyId, productId: id, name: "Caja", factor: 12 } });
  return id;
}

const parse = (lines: LineInput[], changes = {}) =>
  purchaseSchema.parse({
    supplierId: supplier,
    supplierLabel: "",
    buyerId: me,
    warehouseId: warehouse,
    date: "2026-12-29",
    expectedDate: "",
    notes: "",
    lines: lines.map((l) => ({
      productId: product,
      productLabel: "",
      unitName: "Caja",
      quantity: "2",
      unitCost: "120",
      discount: "",
      ...l,
    })),
    ...changes,
  });

const draft = (lines: LineInput[], changes = {}) =>
  service.savePurchase(a, null, parse(lines, changes));

async function order(lines: LineInput[] = [{}], changes = {}) {
  const { id } = await draft(lines, changes);
  await service.confirmPurchase(a, id, true);
  return id;
}

async function receive(id: string, lines: ReceiptLineInput[], ctx = a) {
  const [first] = (await get(id)).lines;
  return service.receivePurchase(
    ctx,
    id,
    receiptSchema.parse({
      receivedById: me,
      warehouseId: warehouse,
      reference: "F-1",
      lines: lines.map((l) => ({
        purchaseLineId: first.id,
        quantity: "1",
        lotCode: "",
        expiresAt: "",
        unitCost: "",
        ...l,
      })),
    }),
  );
}

const get = (id: string) =>
  db.purchase.findUniqueOrThrow({
    where: { id },
    include: { lines: { orderBy: { position: "asc" } } },
  });

const receiptLines = (receiptId: string) =>
  db.receiptLine.findMany({ where: { receiptId }, orderBy: { position: "asc" } });

const stock = async (productId = product) =>
  (
    await db.stockMove.aggregate({ where: { productId }, _sum: { quantity: true } })
  )._sum.quantity?.toNumber() ?? 0;

const cost = async (id = product) =>
  (await db.product.findUniqueOrThrow({ where: { id } })).cost.toNumber();

test("pedir en cajas no mueve existencias; recibir entra en piezas con el costo dividido", async () => {
  const { id, folio } = await draft([{ discount: "10" }]);
  expect(folio).toMatch(/-MTZ-COM-00001$/);
  await expect(receive(id, [{}])).rejects.toThrow("no está confirmada");
  await service.confirmPurchase(a, id);
  const purchase = await get(id);
  // 2 × 120 − 10 % = 216, más 16 %.
  expect([purchase.subtotal, purchase.total].map(Number)).toEqual([216, 250.56]);
  expect([await stock(), purchase.pending]).toEqual([0, true]);

  const receipt = await receive(id, [{ quantity: "15" }]);
  expect(receipt.folio).toMatch(/-REC-00001$/);
  expect([await stock(), await cost()]).toEqual([15, 9]);
  expect((await get(id)).pending).toBe(true);
  await expect(receive(id, [{ quantity: "5" }, { quantity: "5" }])).rejects.toThrow(
    "solo quedan 4 pza",
  );
  await receive(id, [{ quantity: "9" }]);
  expect((await get(id)).pending).toBe(false);
  await expect(receive(id, [{}])).rejects.toThrow("solo quedan 0");
  await expect(cancelDocument(a, receipt.stockDocumentId!, true)).rejects.toThrow("otro módulo");
  expect((await queries.getPurchase(a, id))!.receivedValue).toBe("$216.00");
});

test("el costo se corrige al recibir y se propone en la siguiente compra", async () => {
  const id = await order();
  const [before] = await queries.purchaseProducts(a, [product], supplier);
  expect(proposedCost(before, "Caja")).toBe("120.00");
  await receive(id, [{ quantity: "24", unitCost: "144" }]);
  expect(await cost()).toBe(12);
  const [after] = await queries.purchaseProducts(a, [product], supplier);
  expect([proposedCost(after, "Caja"), proposedCost(after, "")]).toEqual(["144.00", "12.00"]);
  // Otro proveedor sin historial toma el promedio.
  const other = await order([{ unitCost: "240" }], { supplierId: await newSupplier() });
  await receive(other, [{ quantity: "24" }]);
  const [average] = await queries.purchaseProducts(a, [product], await newSupplier());
  expect(average.lastCost).toBe("16");
});

test("quien solo recibe no ve ni cambia costos", async () => {
  const id = await order();
  const ctx = { ...a, permissions: ["purchase.read", "purchase.receive"] };
  await receive(id, [{ quantity: "24", unitCost: "999" }], ctx);
  expect(await cost()).toBe(10);
  const seen = (await queries.getPurchase(ctx, id))!;
  expect(seen).toMatchObject({ totals: [], receivedValue: "", showCosts: false });
  expect(seen.lines[0]).toMatchObject({ unitCost: "", netCost: "", subtotal: "" });
  const list = await queries.listPurchases(ctx, { q: "", page: 1, filters: {} });
  expect(list.rows[0].total).toBeUndefined();
  const logs = await db.auditLog.findMany({ where: { companyId: a.companyId } });
  expect(JSON.stringify(logs.filter((l) => l.entity !== "company"))).not.toMatch(/cost/i);
});

test("cerrar lo no surtido y reabrir", async () => {
  const id = await order();
  await receive(id, [{ quantity: "12" }]);
  await expect(service.closePurchase(a, id, true)).rejects.toThrow("Ya no se podrá recibir");
  await service.closePurchase(a, id, true, true);
  expect((await get(id)).pending).toBe(false);
  await expect(receive(id, [{}])).rejects.toThrow("está cerrada");
  await service.closePurchase(a, id, false);
  await receive(id, [{ quantity: "12" }]);
  await expect(service.closePurchase(a, id, true, true)).rejects.toThrow("nada pendiente");
});

test("lotes y series al recibir", async () => {
  product = await newProduct({ tracking: "SERIAL" });
  const serials = await order([{ unitName: "", quantity: "3" }]);
  await expect(receive(serials, [{ quantity: "3", lotCode: "s1, s2" }])).rejects.toThrow(
    "escribiste 2 series y recibes 3",
  );
  await receive(serials, [{ quantity: "3", lotCode: "s1, s2\ns3" }]);
  const lots = await db.lot.findMany({ where: { productId: product }, orderBy: { code: "asc" } });
  expect(lots.map((l) => l.code)).toEqual(["S1", "S2", "S3"]);

  product = await newProduct({ tracking: "LOT" });
  const id = await order([{ quantity: "1" }]);
  await expect(receive(id, [{ quantity: "12" }])).rejects.toThrow("escribe el lote");
  await receive(id, [
    { quantity: "7", lotCode: "a", expiresAt: "2027-05-31" },
    { quantity: "5", lotCode: "b" },
  ]);
  const [lot] = await db.lot.findMany({ where: { productId: product }, orderBy: { code: "asc" } });
  expect([lot.code, lot.expiresAt]).toEqual(["A", new Date("2027-05-31")]);
  expect(await stock()).toBe(12);
});

test("devolver al proveedor sale al costo con que entró", async () => {
  await receive(await order([{ unitCost: "240" }]), [{ quantity: "24" }]);
  const id = await order([{ unitCost: "120" }]);
  const receipt = await receive(id, [{ quantity: "24" }]);
  expect(await cost()).toBe(15);
  const [line] = await receiptLines(receipt.id);
  const give = (quantity: string) =>
    service.returnPurchase(a, id, {
      warehouseId: warehouse,
      reason: "Dañado",
      quantities: { [line.id]: quantity },
    });
  await expect(give("")).rejects.toThrow("al menos un producto");
  await expect(give("25")).rejects.toThrow("solo quedan 24");
  const back = await give("24");
  expect(back.folio).toMatch(/-DVP-00001$/);
  expect([await stock(), await cost()]).toEqual([24, 20]);
  await expect(give("1")).rejects.toThrow("solo quedan 0");
  await expect(service.cancelReceipt(a, receipt.id, true)).rejects.toThrow("devoluciones");
  // Lo devuelto ya se había recibido: no vuelve a quedar pendiente.
  expect((await get(id)).pending).toBe(false);
  await service.cancelReturn(a, back.id, true);
  await expect(service.cancelReturn(a, back.id, true)).rejects.toThrow("Ya está anulada");
  expect([await stock(), await cost()]).toEqual([48, 15]);
});

test("anular una recepción la deja por recibir; cancelar la compra lo exige", async () => {
  const id = await order();
  const receipt = await receive(id, [{ quantity: "24" }]);
  await expect(service.cancelPurchase(a, id, true)).rejects.toThrow("Anula primero");
  await expect(service.cancelReceipt(a, receipt.id)).rejects.toThrow("saldrá del almacén");
  await service.cancelReceipt(a, receipt.id, true);
  expect([await stock(), (await get(id)).pending]).toEqual([0, true]);
  const buyer = { ...a, permissions: ["purchase.read", "purchase.write"] };
  await expect(service.cancelPurchase(buyer, id, true)).rejects.toThrow("No tienes permiso");
  await service.cancelPurchase(a, id, true);
  expect(await get(id)).toMatchObject({ status: "CANCELLED", pending: false });
});

test("dos recepciones simultáneas no pasan de lo pedido", async () => {
  const id = await order();
  const results = await Promise.allSettled([1, 2].map(() => receive(id, [{ quantity: "24" }])));
  expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
  expect(await stock()).toBe(24);
});

test("sugerencias: lo que falta para el mínimo, menos lo pedido", async () => {
  await saveMinimums(a, product, { minimums: { [warehouse]: "50" }, locations: {} });
  const suggest = async () =>
    (await queries.suggestedLines(a, warehouse)).lines.map((l) => l.quantity);
  expect(await suggest()).toEqual(["50"]);
  const id = await order();
  expect(await suggest()).toEqual(["26"]);
  await receive(id, [{ quantity: "10" }]);
  expect(await suggest()).toEqual(["26"]);
  await service.closePurchase(a, id, true, true);
  expect(await suggest()).toEqual(["40"]);
});

test("validaciones de la compra", async () => {
  await expect(draft([{ unitName: "", quantity: "1.5" }])).rejects.toThrow("enteras");
  // Media caja son 6 piezas.
  await draft([{ quantity: "0.5" }]);
  await expect(draft([{ unitName: "Bulto" }])).rejects.toThrow("ya no se compra por Bulto");
  await expect(draft([{ productId: await newProduct({ isPurchased: false }) }])).rejects.toThrow(
    "no está marcado",
  );
  const { id } = await draft([{ unitCost: "0" }]);
  await expect(service.confirmPurchase(a, id)).rejects.toThrow("Con costo cero");
  await service.confirmPurchase(a, id, true);
  await expect(service.savePurchase(a, id, parse([{}]))).rejects.toThrow("Solo se puede editar");
});

test("equivalencias del producto y bloqueo de unidad con compras", async () => {
  const values = (await getProduct(a, product))!;
  expect(values.units).toEqual([{ name: "Caja", factor: "12" }]);
  const save = (changes = {}) =>
    saveProduct(a, product, productSchema.parse({ ...values, ...changes }), true);
  await expect(save({ units: [{ name: "pieza", factor: "2" }] })).rejects.toThrow(
    "ya es la unidad",
  );
  await expect(save({ units: [{ name: "Caja", factor: "1.5" }] })).rejects.toThrow("entero");
  expect(() =>
    productSchema.parse({ ...values, units: [values.units![0], values.units![0]] }),
  ).toThrow("repetidos");
  const id = await order();
  await save({ units: [{ name: "Caja", factor: "10" }] });
  // La compra conserva la caja de 12.
  await receive(id, [{ quantity: "24" }]);
  await order([{ unitName: "" }]);
  await expect(save({ tracking: "LOT" })).rejects.toThrow("movimientos, compras");
});

test("una empresa no toca las compras de otra", async () => {
  const id = await order();
  const receipt = await receive(id, [{}]);
  const b = await newCompany();
  await expect(service.savePurchase(b, null, parse([{}]))).rejects.toThrow("no existe");
  for (const run of [
    () => service.confirmPurchase(b, id, true),
    () => service.cancelPurchase(b, id, true),
    () => service.closePurchase(b, id, true, true),
    () => receive(id, [{}], b),
    () => service.cancelReceipt(b, receipt.id, true),
    () => service.returnPurchase(b, id, { warehouseId: warehouse, reason: "x", quantities: {} }),
  ])
    await expect(run()).rejects.toThrow("no existe");
  expect(await queries.getPurchase(b, id)).toBeNull();
  expect(await queries.purchaseProducts(b, [product], supplier)).toEqual([]);
});

test("lista: orden y fechas; sin ver costos no se ordena por total", async () => {
  await order();
  const list = async (sort: string, ctx = a) =>
    (await queries.listPurchases(ctx, { q: "", page: 1, filters: {}, sort })).total;
  for (const sort of ["folio", "fecha", "proveedor", "comprador", "-espera", "total"])
    expect(await list(sort)).toBe(1);
  expect(await list("total", { ...a, permissions: ["purchase.read"] })).toBe(1);
  const range = { q: "", page: 1, filters: {}, from: "2020-01-01", to: "2020-01-31" };
  expect((await queries.listPurchases(a, range)).total).toBe(0);
});

test("se recibe en la ubicación elegida y se devuelve desde ella", async () => {
  await db.warehouse.update({ where: { id: warehouse }, data: { usesLocations: true } });
  const { companyId } = a;
  const at = async (code: string) =>
    (await db.location.create({ data: { companyId, warehouseId: warehouse, code } })).id;
  const [a1, b1] = [await at("A-1"), await at("B-1")];
  const id = await order();
  await receive(id, [
    { quantity: "5", locationId: a1 },
    { quantity: "4", locationId: b1 },
    { quantity: "3" },
  ]);
  const spots = async () =>
    Object.fromEntries(
      (await getProductLocations(a, product))!.rows.map((r) => [r.code, r.quantity]),
    );
  expect(await spots()).toEqual({ "A-1": "5 pza", "B-1": "4 pza", "": "3 pza" });
  const [, line] = await db.receiptLine.findMany({
    where: { receipt: { purchaseId: id } },
    orderBy: { position: "asc" },
  });
  const giveBack = (locationId: string) =>
    service.returnPurchase(a, id, {
      warehouseId: warehouse,
      locationId,
      reason: "Dañado",
      quantities: { [line.id]: "4" },
    });
  await expect(giveBack("otra")).rejects.toThrow("no es de ese almacén");
  await giveBack(b1);
  expect(await spots()).toEqual({ "A-1": "5 pza", "": "3 pza" });
});
