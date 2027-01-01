import { randomUUID } from "node:crypto";
import { beforeEach, expect, test } from "vitest";
import type { Ctx } from "@/core/context";
import { db } from "@/core/db";
import { Decimal } from "@/core/money";
import { getDocument, preparable } from "@/modules/inventory/queries";
import { documentSchema, prepareSchema } from "@/modules/inventory/schemas";
import { cancelDocument, postStock, prepare } from "@/modules/inventory/service";
import * as pos from "@/modules/pos/service";
import { getProduct, productOptions } from "@/modules/products/queries";
import { catalogSchema, productSchema } from "@/modules/products/schemas";
import * as products from "@/modules/products/service";
import * as bills from "@/modules/sales/bills";
import * as counter from "@/modules/sales/counter";
import * as kitchen from "@/modules/sales/kitchen";
import { billTicketSchema, cancelItemsSchema, chargeSchema } from "@/modules/sales/schemas";
import * as sales from "@/modules/sales/service";
import { newCompany } from "./helpers";

let a: Ctx;
let warehouseId: string;
let customerId: string;
let list: string;
let kilo: string;
let piece: string;
let meat: string;
let bun: string;
let cheese: string;
let soda: string;
let burger: string;
/** Extra de queso: gasta 0.030 kg. */
let extra: string;
let extras: string;

const save = async (id: string | null, values: object, confirmed = true) =>
  (
    await products.saveProduct(
      a,
      id,
      productSchema.parse({
        ...{ type: "GOOD", sku: "", barcode: "", unitId: kilo, categoryId: "", price: "0" },
        ...{ isSold: true, isPurchased: true, taxIds: [], active: true },
        ...values,
      }),
      confirmed,
    )
  ).id;
const dish = (more = {}) => ({
  ...{ name: "Hamburguesa", type: "SERVICE", unitId: piece, price: "100" },
  ingredients: [
    { ingredientId: meat, quantity: "0.150" },
    { ingredientId: bun, quantity: "1" },
  ],
  modifierGroupIds: [extras],
  ...more,
});
const group = (modifier: object) =>
  catalogSchema.parse({
    kind: "modificadores",
    values: {
      ...{ name: "Extras", minimum: "0", maximum: "", active: true },
      modifiers: [{ id: "", name: "Más queso", price: "15", ...modifier }],
    },
  });
const stockOf = async (productId: string) =>
  (
    await db.stockMove.aggregate({ where: { productId }, _sum: { quantity: true } })
  )._sum.quantity?.toFixed() ?? "0";
const line = (productId: string, quantity: string, modifiers: string[] = []) => ({
  ...{ productId, productLabel: "x", quantity, source: list, modifiers },
  ...{ unitPrice: "", discount: "", lotCode: "" },
});
const open = (lines: object[]) =>
  bills.saveBill(
    a,
    billTicketSchema.parse({
      ...{ id: randomUUID(), customerId, lines },
      bill: {
        ...{ type: "TAKEOUT", tableId: null, guests: "", name: "Ana", phone: "", address: "" },
        version: 0,
      },
    }),
    true,
  );
const charge = async (id: string, total: string, confirmed = false) => {
  const { bill, values } = (await bills.getBill(a, id))!;
  const payments = [{ method: "CASH", amount: total, reference: "" }];
  const input = { id, customerId, lines: values.lines, bill, total, payments };
  return counter.chargeSale(a, chargeSchema.parse(input), confirmed);
};

beforeEach(async () => {
  a = await newCompany();
  const { companyId } = a;
  warehouseId = (await db.warehouse.findFirstOrThrow({ where: { companyId } })).id;
  await db.shippingMethod.create({ data: { companyId, name: "Mostrador", type: "IN_STORE" } });
  list = (await db.priceList.create({ data: { companyId, name: "Público", discount: 0 } })).id;
  customerId = (await counter.genericCustomer(a)).id;
  await db.contact.update({ where: { id: customerId }, data: { priceListId: list } });
  const unit = (name: string, allowsDecimals: boolean) =>
    db.unit.upsert({
      where: { companyId_name: { companyId, name } },
      create: { companyId, name, symbol: name, allowsDecimals },
      update: { allowsDecimals },
    });
  kilo = (await unit("Kilo", true)).id;
  piece = (await unit("Pieza", false)).id;
  const kitchenArea = catalogSchema.parse({
    kind: "categorias",
    values: { name: "Comida", area: "KITCHEN", active: true },
  });
  const categoryId = (await products.saveCatalog(a, null, kitchenArea)).id;
  meat = await save(null, { name: "Carne" });
  cheese = await save(null, { name: "Queso" });
  bun = await save(null, { name: "Pan", unitId: piece });
  soda = await save(null, { name: "Refresco", unitId: piece, price: "20", categoryId });
  const saved = await products.saveCatalog(
    a,
    null,
    group({ ingredientId: cheese, quantity: "0.030" }),
  );
  extras = saved.id;
  extra = (await db.modifier.findFirstOrThrow({ where: { groupId: extras } })).id;
  burger = await save(null, dish({ categoryId }));
  const stock = (productId: string, quantity: string, cost: string) => ({
    ...{ productId, quantity: new Decimal(quantity), lotCode: null, unitCost: new Decimal(cost) },
  });
  await db.$transaction((tx) =>
    postStock(tx, a, {
      ...{ type: "IN", warehouseId, reason: "Compra" },
      lines: [
        ...[stock(meat, "1", "200"), stock(bun, "10", "5")],
        ...[stock(cheese, "1", "100"), stock(soda, "5", "10")],
      ],
    }),
  );
  const { id: registerId } = await pos.saveRegister(a, null, {
    ...{ name: "Caja", warehouseId, mode: "RESTAURANT", active: true },
  });
  await pos.openShift(a, { registerId, openingCash: "0" });
});

test("al cobrar salen los ingredientes, los de los extras y los bienes, y queda el costo", async () => {
  const { id } = await open([line(burger, "2", [extra]), line(soda, "1")]);
  expect(await stockOf(meat)).toBe("1");
  await charge(id, "250");
  const stocks = await Promise.all([meat, bun, cheese, soda].map(stockOf));
  expect(stocks).toEqual(["0.7", "8", "0.94", "4"]);
  const lines = await db.saleLine.findMany({ where: { saleId: id }, orderBy: { position: "asc" } });
  // 0.150 × 200 + 5 + 0.030 × 100
  expect(lines.map((l) => l.unitCost.toFixed())).toEqual(["38", "10"]);

  // Devolver un platillo no regresa sus ingredientes; cancelar la venta, sí.
  const quantities = { [lines[0].id]: "1", [lines[1].id]: "1" };
  const back = { warehouseId, reason: "Frío", locationId: "", quantities };
  const { id: returned } = await sales.addReturn(a, id, back);
  expect(await Promise.all([meat, soda].map(stockOf))).toEqual(["0.7", "5"]);
  await sales.cancelReturn(a, returned, true);
  const { payments } = await db.sale.findUniqueOrThrow({
    where: { id },
    include: { payments: true },
  });
  await sales.cancelPayment(a, payments[0].paymentId, true);
  await sales.cancelSale(a, id, true);
  expect(await Promise.all([meat, soda].map(stockOf))).toEqual(["1", "5"]);
});

test("sin ingredientes suficientes manda el almacén", async () => {
  const { id } = await open([line(burger, "7")]);
  await expect(charge(id, "700")).rejects.toThrow("Carne: en");
  await db.warehouse.update({ where: { id: warehouseId }, data: { allowNegative: true } });
  await charge(id, "700");
  expect(await stockOf(meat)).toBe("-0.05");
});

test("vender bajo el costo de la receta pide autorización", async () => {
  await save(burger, dish({ price: "20" }));
  const { id } = await open([line(burger, "1")]);
  await expect(charge(id, "20")).rejects.toThrow("Por debajo del costo: Hamburguesa");
  await charge(id, "20", true);
});

test("lo cancelado ya preparado sale como merma y se puede anular en Inventario", async () => {
  const { id } = await open([line(burger, "3", [extra]), line(soda, "1")]);
  const sent = async () =>
    (await db.saleLine.findMany({ where: { saleId: id }, orderBy: { position: "asc" } })).map(
      (l) => l.sentId!,
    );
  const cancel = (quantities: object, prepared = false) =>
    bills.cancelItems(a, id, cancelItemsSchema.parse({ reason: "Se cayó", quantities, prepared }));
  const [food, drink] = await sent();
  await cancel({ [food]: "1" });
  expect(await stockOf(meat)).toBe("1");

  // Aunque la cocina no lo marcara. El refresco no tiene receta: regresa a la barra.
  await cancel({ [food]: "1", [drink]: "1" }, true);
  expect(await Promise.all([meat, cheese, soda].map(stockOf))).toEqual(["0.85", "0.97", "5"]);
  const waste = await db.stockDocument.findFirstOrThrow({
    where: { companyId: a.companyId, type: "OUT" },
  });
  expect(waste.reason).toMatch(/^Merma de .*VTA\/\d+: Se cayó$/);

  // Lo que la cocina marcó listo cuenta sin pedirlo.
  await kitchen.setItemReady(a, food, true);
  const rest = cancelItemsSchema.parse({ reason: "Error", quantities: { [food]: "1" } });
  await bills.cancelItems(a, id, rest, true);
  expect(await stockOf(meat)).toBe("0.7");

  await cancelDocument(a, waste.id, true);
  expect(await stockOf(meat)).toBe("0.85");
});

test("una receta solo lleva bienes sin lote, sin repetir y en cantidades de su unidad", async () => {
  const recipe = (...ingredients: [string, string][]) =>
    save(
      burger,
      dish({
        ingredients: ingredients.map(([ingredientId, quantity]) => ({ ingredientId, quantity })),
      }),
    );
  await expect(recipe([burger, "1"])).rejects.toThrow("es un servicio");
  await expect(recipe([bun, "0.5"])).rejects.toThrow("cantidades enteras");
  await expect(recipe([meat, "0"])).rejects.toThrow("mayor que cero");
  await expect(recipe([meat, "1"], [meat, "2"])).rejects.toThrow("otra línea");
  const lot = await save(null, { name: "Crema", tracking: "LOT" });
  await expect(recipe([lot, "1"])).rejects.toThrow("lote o serie");
  await expect(recipe([randomUUID(), "1"])).rejects.toThrow("no existe");
  const other = await newCompany();
  await expect(
    products.saveCatalog(other, null, group({ ingredientId: meat, quantity: "1" })),
  ).rejects.toThrow("no existe");
  expect(() => group({ ingredientId: meat, quantity: "" })).toThrow("Escribe cuánto gasta");

  await expect(save(meat, { name: "Carne", active: false })).rejects.toThrow(
    "Es ingrediente de Hamburguesa",
  );
  await expect(save(cheese, { name: "Queso", unitId: piece })).rejects.toThrow();

  const product = (await getProduct(a, burger))!;
  expect(product.ingredients).toMatchObject([
    { ingredientId: meat, quantity: "0.15" },
    { ingredientId: bun, quantity: "1" },
  ]);
  expect((await productOptions(a, product, burger)).recipeCost).toBe("$35.00");
  const limited = { ...a, permissions: ["product.read"] };
  expect((await productOptions(limited, product, burger)).recipeCost).toBeNull();
});

/** Aderezo: una tanda lleva 0.3 kg de queso y 0.1 de carne, y rinde 2 kg. */
const dressing = (more = {}) => ({
  ...{ name: "Aderezo", isSold: false, isPurchased: false, recipeYield: "2" },
  ingredients: [
    { ingredientId: cheese, quantity: "0.3" },
    { ingredientId: meat, quantity: "0.1" },
  ],
  ...more,
});
const make = (productId: string, more = {}) =>
  prepare(
    a,
    prepareSchema.parse({
      ...{ productId, warehouseId, batches: "1", quantity: "", notes: "" },
      ...more,
    }),
  );
const costOf = async (id: string) =>
  (await db.product.findUniqueOrThrow({ where: { id } })).cost.toFixed();

test("preparar saca los ingredientes, mete lo hecho a su costo y se puede cancelar", async () => {
  const sauce = await save(null, dressing());
  expect(await preparable(a)).toMatchObject([{ value: sauce, yields: "2" }]);
  // Dos tandas: 0.6 × 100 + 0.2 × 200 = 100, entre 4 kg.
  const { id } = await make(sauce, { batches: "2" });
  const stocks = () => Promise.all([cheese, meat, sauce].map(stockOf));
  expect(await stocks()).toEqual(["0.4", "0.8", "4"]);
  expect(await costOf(sauce)).toBe("25");
  const document = (await getDocument(a, id))!;
  expect(document.folio).toMatch(/PRE\/00001$/);
  expect(document.values.lines.map((l) => l.quantity)).toEqual(["-0.6", "-0.2", "+4"]);

  await cancelDocument(a, id, true);
  expect(await stocks()).toEqual(["1", "1", "0"]);
  // Si sale menos, cada kilo cuesta más.
  await make(sauce, { quantity: "1" });
  expect(await costOf(sauce)).toBe("50");
  // Sin ingredientes suficientes no se guarda nada.
  await expect(make(sauce, { batches: "9" })).rejects.toThrow("Queso: en");
  expect(await stocks()).toEqual(["0.7", "0.9", "1"]);
});

test("un platillo gasta el preparado y no lo que lleva dentro", async () => {
  const sauce = await save(null, dressing());
  await make(sauce);
  await save(burger, dish({ ingredients: [{ ingredientId: sauce, quantity: "0.5" }] }));
  const { id } = await open([line(burger, "1")]);
  await charge(id, "100");
  expect(await Promise.all([sauce, cheese].map(stockOf))).toEqual(["1.5", "0.7"]);

  // Vendido solo, tampoco vuelve a gastar su receta.
  await save(sauce, dressing({ isSold: true, price: "100" }));
  await charge((await open([line(sauce, "1")])).id, "100");
  expect(await Promise.all([sauce, cheese].map(stockOf))).toEqual(["0.5", "0.7"]);
});

test("qué se puede preparar", async () => {
  const sauce = await save(null, dressing());
  const self = { ingredients: [{ ingredientId: sauce, quantity: "1" }] };
  await expect(save(sauce, dressing(self))).rejects.toThrow("su propio ingrediente");
  await expect(save(null, dressing({ name: "B", tracking: "LOT" }))).rejects.toThrow("lotes");
  await expect(
    save(null, dressing({ name: "C", unitId: piece, recipeYield: "1.5" })),
  ).rejects.toThrow("número entero");
  await expect(save(null, dressing({ name: "D", ingredients: [] }))).rejects.toThrow("se vende");
  await expect(make(cheese)).rejects.toThrow("no tiene receta");
  await expect(make(burger)).rejects.toThrow("no tiene receta");
  const other = await newCompany();
  const input = { productId: sauce, batches: "1", quantity: "", notes: "" };
  await expect(prepare(other, prepareSchema.parse({ ...input, warehouseId }))).rejects.toThrow(
    "El almacén no existe",
  );
  // No se cuela por la captura normal de movimientos.
  const row = { productId: sauce, productLabel: "", quantity: "1", lotCode: "", expiresAt: "" };
  const lines = [{ ...row, unitCost: "", locationId: "", toLocationId: "" }];
  expect(() =>
    documentSchema.parse({ type: "PREPARE", warehouseId, toWarehouseId: "", reason: "x", lines }),
  ).toThrow("Usa Preparar");
  const product = (await getProduct(a, sauce))!;
  expect((await productOptions(a, product, sauce)).recipeCost).toBe("$25.00");
});
