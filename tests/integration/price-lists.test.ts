import { beforeEach, expect, test } from "vitest";
import type { Ctx } from "@/core/context";
import { db } from "@/core/db";
import { Decimal } from "@/core/money";
import { withImplied } from "@/core/permissions";
import { contactSchema } from "@/modules/contacts/schemas";
import { saveContact } from "@/modules/contacts/service";
import { adjustPrice, listPrice } from "@/modules/price-lists/pricing";
import { listItems, productPrices } from "@/modules/price-lists/queries";
import { percentSchema, priceListSchema, productTiersSchema } from "@/modules/price-lists/schemas";
import * as service from "@/modules/price-lists/service";
import { newCompany } from "./helpers";

const d = (n: string | number) => new Decimal(n);
const list = (changes = {}) =>
  priceListSchema.parse({
    name: "Mayoreo",
    discount: "5",
    active: true,
    replacementId: "",
    ...changes,
  });
const page = { q: "", page: 1, filters: {} };

let a: Ctx;
let b: Ctx;
beforeEach(async () => {
  [a, b] = await Promise.all([newCompany(), newCompany()]);
});

async function newProduct({ companyId }: Ctx, sku = "M1", unitName = "Pieza") {
  const unit = await db.unit.findFirstOrThrow({ where: { companyId, name: unitName } });
  return db.product.create({
    data: { companyId, sku, name: `Producto ${sku}`, type: "GOOD", unitId: unit.id, price: 100 },
  });
}

const setTiers = (
  ctx: Ctx,
  listId: string,
  productId: string,
  tiers: [string, string][],
  isNew = true,
) =>
  service.saveProductTiers(
    ctx,
    listId,
    productTiersSchema.parse({
      productId,
      tiers: tiers.map(([minQuantity, price]) => ({ minQuantity, price })),
    }),
    isNew,
  );

const customer = (priceListId: string, name = "Cliente") =>
  contactSchema.parse({
    name,
    legalName: "",
    taxId: "",
    email: "",
    phone: "",
    isCustomer: true,
    isSupplier: false,
    salespersonId: "",
    priceListId,
    creditLimit: "0",
    paymentTermId: "",
    supplierTermId: "",
    active: true,
    addresses: [],
    people: [],
  });

test("elige precio fijo por cantidad, luego descuento, luego precio base", () => {
  const tiers = [
    { minQuantity: d(10), price: d(90) },
    { minQuantity: d(50), price: d(80) },
  ];
  const price = (quantity: number, discount = 5, t = tiers) =>
    listPrice(d(100), { discount: d(discount), tiers: t }, quantity).toNumber();
  expect(price(5)).toBe(95);
  expect(price(10)).toBe(90);
  expect(price(49.5)).toBe(90);
  expect(price(50)).toBe(80);
  expect(price(5, 0)).toBe(100);
  expect(listPrice(d(80), { discount: d(5), tiers: [] }, 1).toNumber()).toBe(76);
});

test("el ajuste redondea a 2 decimales o a los que ya tuviera", () => {
  expect(adjustPrice(d("99.99"), "5").toFixed()).toBe("104.99");
  expect(adjustPrice(d("0.1234"), "10").toFixed()).toBe("0.1357");
  expect(adjustPrice(d(100), "-3.5").toFixed()).toBe("96.5");
});

test("valida descuento, porcentaje y cantidades", () => {
  expect(() => list({ discount: "101" })).toThrow();
  for (const bad of ["0", "-100", "abc", ""])
    expect(percentSchema.safeParse(bad).success).toBe(false);
  const tiers = (rows: object[]) =>
    productTiersSchema.safeParse({ productId: "x", tiers: rows }).success;
  expect(tiers([{ minQuantity: "0", price: "1" }])).toBe(false);
  expect(tiers([{ minQuantity: "1", price: "0.00" }])).toBe(false);
  expect(tiers([{ minQuantity: "x", price: "1" }])).toBe(false);
  expect(
    tiers([
      { minQuantity: "1", price: "5" },
      { minQuantity: "1.0", price: "4" },
    ]),
  ).toBe(false);
});

test("guarda, reemplaza y quita los precios de un producto", async () => {
  const [{ id }, product] = await Promise.all([
    service.savePriceList(a, null, list()),
    newProduct(a),
  ]);
  await setTiers(a, id, product.id, [
    ["10", "90"],
    ["1", "97.5"],
  ]);
  expect((await listItems(a, id, page)).rows.map((r) => [r.from, r.price])).toEqual([
    ["1 pza", "$97.50"],
    ["10 pza", "$90.00"],
  ]);
  await expect(setTiers(a, id, product.id, [["1", "1"]])).rejects.toThrow("ya está en la lista");
  // Intercambiar cantidades no choca con la llave.
  await setTiers(
    a,
    id,
    product.id,
    [
      ["1", "90"],
      ["10", "80"],
    ],
    false,
  );
  const log = await db.auditLog.findFirstOrThrow({
    where: { entityId: id },
    orderBy: { createdAt: "desc" },
  });
  expect(log.data).toMatchObject({
    previous: [
      { minQuantity: "1", price: "97.5" },
      { minQuantity: "10", price: "90" },
    ],
  });
  const prices = await productPrices(a, product.id);
  expect(prices.base).toBe("$100.00");
  expect(prices.lists).toMatchObject([
    { values: { name: "Mayoreo" }, price: "$90.00", detail: expect.stringContaining("$80.00") },
  ]);
  await setTiers(a, id, product.id, [], false);
  expect((await listItems(a, id, page)).total).toBe(0);
});

test("la cantidad mínima respeta los decimales de la unidad", async () => {
  const { id } = await service.savePriceList(a, null, list());
  const [piece, kilo] = [await newProduct(a), await newProduct(a, "K1", "Kilogramo")];
  await expect(setTiers(a, id, piece.id, [["1.5", "9"]])).rejects.toThrow("enteras");
  await setTiers(a, id, kilo.id, [["1.5", "9"]]);
});

test("ajusta toda la lista y registra los precios", async () => {
  const { id } = await service.savePriceList(a, null, list());
  await expect(service.adjustPriceList(a, id, "5")).rejects.toThrow("no tiene precios");
  const [one, two] = [await newProduct(a), await newProduct(a, "M2")];
  await setTiers(a, id, one.id, [["1", "99.99"]]);
  await setTiers(a, id, two.id, [["1", "0.01"]]);
  const preview = (await listItems(a, id, page, "5")).rows.map((r) => r.adjusted);
  await service.adjustPriceList(a, id, "5");
  expect((await listItems(a, id, page)).rows.map((r) => r.price)).toEqual(preview);
  expect(preview).toEqual(["$104.99", "$0.01"]);
  await expect(service.adjustPriceList(a, id, "-90")).rejects.toThrow("quedaría en cero");
  expect((await listItems(a, id, page)).rows.map((r) => r.price)).toEqual(preview);
});

test("dos ajustes simultáneos se aplican los dos", async () => {
  const { id } = await service.savePriceList(a, null, list());
  await setTiers(a, id, (await newProduct(a)).id, [["1", "100"]]);
  await Promise.all([service.adjustPriceList(a, id, "10"), service.adjustPriceList(a, id, "10")]);
  expect((await listItems(a, id, page)).rows[0].price).toBe("$121.00");
});

test("archivar una lista con clientes exige pasarlos a otra activa", async () => {
  const from = await service.savePriceList(a, null, list());
  const to = await service.savePriceList(a, null, list({ name: "Nueva" }));
  const contact = await saveContact(a, null, customer(from.id));
  const archive = (replacementId: string) =>
    service.savePriceList(a, from.id, list({ active: false, replacementId }));
  await expect(archive("")).rejects.toThrow("Elige a qué lista");
  await expect(archive(from.id)).rejects.toThrow("Elige a qué lista");
  await archive(to.id);
  const moved = await db.contact.findUniqueOrThrow({ where: { id: contact.id } });
  expect(moved.priceListId).toBe(to.id);
  // Archivada, ya no se puede asignar.
  await expect(saveContact(a, null, customer(from.id, "Otro"))).rejects.toThrow("archivada");
});

test("sin permiso de crédito no se cambia la lista del cliente", async () => {
  const { id } = await service.savePriceList(a, null, list());
  const contact = await saveContact(a, null, customer(id));
  await saveContact({ ...a, permissions: ["contact.write"] }, contact.id, customer(""));
  const after = await db.contact.findUniqueOrThrow({ where: { id: contact.id } });
  expect(after.priceListId).toBe(id);
});

test("una empresa no usa listas ni productos de otra", async () => {
  const { id } = await service.savePriceList(b, null, list());
  const [mine, theirs] = [await newProduct(a), await newProduct(b)];
  await expect(service.savePriceList(a, id, list())).rejects.toThrow("no existe");
  await expect(setTiers(a, id, mine.id, [["1", "1"]])).rejects.toThrow("no existe");
  await expect(setTiers(b, id, mine.id, [["1", "1"]])).rejects.toThrow("no existe");
  await setTiers(b, id, theirs.id, [["1", "1"]]);
  await expect(service.adjustPriceList(a, id, "5")).rejects.toThrow("no existe");
  await expect(saveContact(a, null, customer(id))).rejects.toThrow("lista de precios");
  expect((await listItems(a, id, page)).total).toBe(0);
});

test("cambiar precios incluye ver productos y listas", () => {
  expect(withImplied(["product.price"]).sort()).toEqual([
    "priceList.read",
    "product.price",
    "product.read",
    "product.write",
  ]);
});
