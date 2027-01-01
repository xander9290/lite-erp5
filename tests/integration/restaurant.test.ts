import { randomUUID } from "node:crypto";
import { beforeEach, expect, test } from "vitest";
import { lineAmounts } from "@/core/amounts";
import type { Ctx } from "@/core/context";
import { db } from "@/core/db";
import { Decimal } from "@/core/money";
import * as pos from "@/modules/pos/service";
import { menuButtons } from "@/modules/products/queries";
import { catalogSchema, productSchema } from "@/modules/products/schemas";
import * as products from "@/modules/products/service";
import * as counter from "@/modules/sales/counter";
import { getSale } from "@/modules/sales/queries";
import { chargeSchema, ticketSchema } from "@/modules/sales/schemas";
import { newCompany } from "./helpers";

let a: Ctx;
let warehouseId: string;
let customerId: string;
let list: string;
let unitId: string;
let taxId: string;
/** Platillo de 120 con IVA; pregunta Término (1) y Extras (hasta 2). */
let burger: string;
let options: Record<string, string>;

type Group = { name: string; minimum: string; maximum: string; options: [string, string][] };
const saveGroup = (
  ctx: Ctx,
  id: string | null,
  { options, ...group }: Group,
  ids: Record<string, string> = {},
) =>
  products.saveCatalog(
    ctx,
    id,
    catalogSchema.parse({
      kind: "modificadores",
      values: {
        ...group,
        modifiers: options.map(([name, price]) => ({ id: ids[name] ?? "", name, price })),
        active: true,
      },
    }),
  );
const newCategory = async (name: string, more = {}) =>
  (
    await products.saveCatalog(
      a,
      null,
      catalogSchema.parse({ kind: "categorias", values: { name, active: true, ...more } }),
    )
  ).id;
const newDish = async (name: string, more = {}) =>
  (
    await products.saveProduct(
      a,
      null,
      productSchema.parse({
        ...{ name, type: "SERVICE", sku: "", barcode: "", unitId, categoryId: "" },
        ...{ isSold: true, isPurchased: false, price: "103.4483", taxIds: [taxId], active: true },
        ...more,
      }),
    )
  ).id;
const openRegister = async (mode: "STORE" | "RESTAURANT") => {
  const { id } = await pos.saveRegister(a, null, { name: mode, warehouseId, mode, active: true });
  return (await pos.openShift(a, { registerId: id, openingCash: "0" })).id;
};
const line = (modifiers: string[], more = {}) => ({
  ...{ productId: burger, productLabel: "Hamburguesa", quantity: "1", source: list },
  ...{ unitPrice: "", discount: "", lotCode: "", modifiers, ...more },
});
const ticket = (lines: ReturnType<typeof line>[], id: string = randomUUID()) => ({
  ...{ id, customerId, lines },
});
const park = (values: ReturnType<typeof ticket>) => counter.parkSale(a, ticketSchema.parse(values));
const charge = (values: ReturnType<typeof ticket>, total: string) =>
  counter.chargeSale(
    a,
    chargeSchema.parse({
      ...values,
      total,
      payments: [{ method: "CASH", amount: total, reference: "" }],
    }),
  );

beforeEach(async () => {
  a = await newCompany();
  const { companyId } = a;
  const where = { companyId };
  warehouseId = (await db.warehouse.findFirstOrThrow({ where })).id;
  await db.shippingMethod.create({ data: { companyId, name: "Mostrador", type: "IN_STORE" } });
  list = (await db.priceList.create({ data: { companyId, name: "Público", discount: 0 } })).id;
  customerId = (await counter.genericCustomer(a)).id;
  await db.contact.update({ where: { id: customerId }, data: { priceListId: list } });
  unitId = (await db.unit.findFirstOrThrow({ where: { companyId, name: "Servicio" } })).id;
  taxId = (await db.tax.findFirstOrThrow({ where: { companyId, isDefault: true } })).id;
  const cooking = await saveGroup(a, null, {
    ...{ name: "Término", minimum: "1", maximum: "1" },
    options: [
      ["Medio", ""],
      ["Bien cocido", ""],
    ],
  });
  const extras = await saveGroup(a, null, {
    ...{ name: "Extras", minimum: "", maximum: "2" },
    options: [
      ["Más aderezo", "15"],
      ["Queso", "20"],
      ["Tocino", "25"],
    ],
  });
  options = Object.fromEntries(
    (await db.modifier.findMany({ where })).map((m) => [m.name, m.id] as const),
  );
  burger = await newDish("Hamburguesa", { modifierGroupIds: [cooking.id, extras.id] });
});

test("los extras se suman con impuestos y quedan detallados en la venta", async () => {
  await openRegister("RESTAURANT");
  const values = ticket([
    line([options["Más aderezo"], options.Medio], { note: "Sin sal" }),
    line([options.Medio], { quantity: "2" }),
  ]);
  const { id } = await park(values);
  // Retomar y guardar otra vez no suma el extra dos veces.
  const pending = (await counter.getPending(a, id))!;
  expect(pending.values.lines[0]).toMatchObject({ unitPrice: "", note: "Sin sal" });
  expect(pending.values.lines[0].modifiers).toEqual([options.Medio, options["Más aderezo"]]);
  await charge(values, "375.00");
  const sale = (await getSale(a, id))!;
  expect(sale.total).toBe("$375.00");
  expect(sale.lines[0].detail).toBe("Medio, Más aderezo +$15.00, Sin sal");
  expect((await counter.getTicket(a, id))!.lines[0].total).toBe("$135.00");
});

test("exige los obligatorios y no pasa del máximo", async () => {
  await openRegister("RESTAURANT");
  await expect(park(ticket([line([])]))).rejects.toThrow("Término: elige 1");
  const { Medio, Queso, Tocino } = options;
  const all = [Medio, Queso, Tocino, options["Más aderezo"]];
  await expect(park(ticket([line(all)]))).rejects.toThrow("Extras: hasta 2");
  await expect(park(ticket([line([Medio, randomUUID()])]))).rejects.toThrow(
    "ya no está disponible",
  );
});

test("en miscelánea los modificadores no son obligatorios", async () => {
  await openRegister("STORE");
  const { id } = await charge(ticket([line([])]), "120.00");
  expect((await getSale(a, id))!.lines[0].detail).toBe("");
});

test("un precio libre no absorbe el extra al retomar la venta", async () => {
  await openRegister("RESTAURANT");
  const free = line([options.Medio, options.Queso], { source: "manual", unitPrice: "100" });
  const { id } = await park(ticket([free]));
  const { values } = (await counter.getPending(a, id))!;
  expect(values.lines[0].unitPrice).toBe("100.00");
  await charge(ticket([free], id), "136.00");
});

test("cambiar un grupo conserva sus opciones, y el costo pide permiso de precios", async () => {
  const { id } = await db.modifierGroup.findFirstOrThrow({
    where: { companyId: a.companyId, name: "Extras" },
  });
  const group = (price: string) => ({
    ...{ name: "Extras", minimum: "", maximum: "" },
    options: [
      ["Queso", "20"],
      ["Más aderezo", price],
    ] as [string, string][],
  });
  const clerk = { ...a, permissions: ["catalog.write"] };
  await expect(saveGroup(clerk, id, group("18"), options)).rejects.toThrow("permiso");
  await saveGroup(clerk, id, group("15"), options);
  const saved = await db.modifier.findMany({
    where: { groupId: id },
    orderBy: { position: "asc" },
  });
  expect(saved.map((m) => m.id)).toEqual([options.Queso, options["Más aderezo"]]);
});

test("los botones siguen su orden, heredan color y respetan lo oculto y lo agotado", async () => {
  await openRegister("RESTAURANT");
  const drinks = await newCategory("Bebidas", { color: "info", position: "2" });
  const sodas = await newCategory("Refrescos", { parentId: drinks });
  const food = await newCategory("Comida", { position: "1" });
  const secret = await newCategory("Interno", { hasButton: false });
  const cola = await newDish("Cola", { categoryId: sodas });
  await newDish("Taco", { categoryId: food });
  await newDish("Oculto", { categoryId: food, hasButton: false });
  await newDish("Uniforme", { categoryId: secret });
  await products.setSoldOut(a, cola, a.branchId, true);

  const menu = await menuButtons(a, a.branchId);
  expect(menu.categories.map((c) => c.name)).toEqual(["Refrescos", "Comida", "Bebidas"]);
  expect(menu.products.map((p) => [p.name, p.color, p.soldOut])).toEqual([
    ["Cola", "info", true],
    ["Hamburguesa", "neutral", false],
    ["Taco", "neutral", false],
  ]);
  await products.setSoldOut(a, cola, a.branchId, false);
  expect((await menuButtons(a, a.branchId)).products[0].soldOut).toBe(false);
});

test("un producto no toma grupos de otra empresa", async () => {
  const b = await newCompany();
  const other = await saveGroup(b, null, {
    ...{ name: "Ajeno", minimum: "", maximum: "" },
    options: [["Uno", ""]],
  });
  await expect(newDish("Sopa", { modifierGroupIds: [other.id] })).rejects.toThrow("no existe");
});

test("un precio en pesos cerrados con IVA se cobra exacto, con o sin extra", () => {
  const taxes = [{ name: "IVA", rate: "16", kind: "TRANSFER" as const }];
  const net = (amount: number) => new Decimal(amount).div(1.16).toDecimalPlaces(4);
  for (let price = 1; price <= 1000; price++) {
    expect(lineAmounts(net(price), "", "1", taxes).total.toFixed(2)).toBe(`${price}.00`);
    expect(lineAmounts(net(price).plus(net(15)), "", "1", taxes).total.toFixed(2)).toBe(
      `${price + 15}.00`,
    );
  }
});
