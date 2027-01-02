import { beforeEach, expect, test } from "vitest";
import type { Ctx } from "@/core/context";
import { db } from "@/core/db";
import { priceWithTaxes } from "@/modules/products/pricing";
import {
  copyProduct,
  getProduct,
  listProducts,
  parentCategories,
  productOptions,
} from "@/modules/products/queries";
import {
  catalogSchema,
  productSchema,
  type CatalogValues,
  type ProductValues,
} from "@/modules/products/schemas";
import * as service from "@/modules/products/service";
import { recordHistory } from "@/modules/admin/queries";
import { newCompany } from "./helpers";

let a: Ctx;
let b: Ctx;
let values: ProductValues;

beforeEach(async () => {
  [a, b] = await Promise.all([newCompany(), newCompany()]);
  const { units, taxes } = await productOptions(a);
  values = {
    name: "Martillo",
    type: "GOOD",
    sku: "",
    barcode: "",
    unitId: units.find((u) => u.label.startsWith("Pieza"))!.value,
    categoryId: "",
    isSold: true,
    isPurchased: true,
    price: "100",
    taxIds: taxes.filter((t) => t.isDefault).map((t) => t.value),
    active: true,
  };
});

const save = (
  ctx: Ctx,
  id: string | null,
  changes: Partial<ProductValues> = {},
  confirmed = false,
) => service.saveProduct(ctx, id, productSchema.parse({ ...values, ...changes }), confirmed);
const saveCatalog = (ctx: Ctx, id: string | null, input: CatalogValues) =>
  service.saveCatalog(ctx, id, catalogSchema.parse(input));

test("calcula el precio con traslados y retenciones sin errores de redondeo", () => {
  const iva = { rate: "16", kind: "TRANSFER" as const };
  const retention = { rate: "10.6667", kind: "WITHHOLDING" as const };
  expect(priceWithTaxes("100", [iva]).toFixed(2)).toBe("116.00");
  expect(priceWithTaxes("100", [iva, retention]).toFixed(2)).toBe("105.33");
  expect(priceWithTaxes("1.005", []).toFixed(2)).toBe("1.01");
  expect(priceWithTaxes("99999999999999.9999", []).toFixed(2)).toBe("100000000000000.00");
});

test("valida uso, precio y tasa", () => {
  const ok = (v: object) => productSchema.safeParse({ ...values, ...v }).success;
  expect(ok({ isSold: false, isPurchased: false })).toBe(false);
  expect(ok({ price: "-1" })).toBe(false);
  expect(ok({ price: "1.12345" })).toBe(false);
  expect(ok({ unitId: "" })).toBe(false);
  const tax = { name: "X", kind: "TRANSFER", isDefault: false, active: true };
  expect(
    catalogSchema.safeParse({ kind: "impuestos", values: { ...tax, rate: "101" } }).success,
  ).toBe(false);
});

test("asigna un SKU con folio y salta los que ya existen", async () => {
  await save(a, null, { name: "Manual", sku: "prod-00001" });
  const product = await save(a, null);
  expect(product.sku).toBe("PROD-00002");
  // Vaciar el SKU al editar conserva el que tenía.
  expect((await save(a, product.id, { sku: "" })).sku).toBe("PROD-00002");
});

test("SKU y código de barras son únicos en la empresa", async () => {
  await save(a, null, { sku: "M1", barcode: "750" });
  await expect(save(a, null, { name: "Otro", sku: "m1" })).rejects.toThrow("SKU ya lo tiene");
  await expect(save(a, null, { name: "Otro", barcode: "750" })).rejects.toThrow("barras ya lo");
  // Varios productos sin código de barras son válidos.
  await save(a, null, { name: "Uno" });
  await save(a, null, { name: "Dos" });
});

test("nombre repetido y precio en cero avisan, y se pueden confirmar", async () => {
  await save(a, null);
  await expect(save(a, null, { name: "MARTILLO", price: "0" })).rejects.toThrow(
    /Ya hay un producto.*precio está en cero/,
  );
  const product = await save(a, null, { name: "MARTILLO", price: "0" }, true);
  // Ya aceptado, no vuelve a avisar al editar otra cosa.
  await save(a, product.id, { name: "MARTILLO", price: "0", barcode: "1" });
});

test("sin permiso de precios, el precio no cambia", async () => {
  const limited = { ...a, permissions: ["product.write"] };
  const product = await save(a, null);
  await save(limited, product.id, { price: "1", barcode: "9" });
  expect(await getProduct(a, product.id)).toMatchObject({ price: "100.00", barcode: "9" });
  const created = await save(limited, null, { name: "Nuevo", price: "50" });
  expect(await getProduct(a, created.id)).toMatchObject({ price: "0.00" });
});

test("la auditoría guarda el precio anterior", async () => {
  const product = await save(a, null);
  await save(a, product.id, { price: "120.5" });
  const log = await db.auditLog.findFirstOrThrow({
    where: { entityId: product.id, action: "update" },
  });
  expect(log.data).toMatchObject({ previousPrice: "100", price: "120.5" });
});

test("una empresa no usa ni modifica productos y catálogos de otra", async () => {
  const other = await productOptions(b);
  await expect(save(a, null, { unitId: other.units[0].value })).rejects.toThrow("unidad");
  await expect(save(a, null, { taxIds: [other.taxes[0].value] })).rejects.toThrow("impuesto");
  const category = await saveCatalog(b, null, {
    kind: "categorias",
    values: { name: "Suya", parentId: "", active: true },
  });
  await expect(save(a, null, { categoryId: category.id })).rejects.toThrow("categoría");
  await expect(
    saveCatalog(a, category.id, {
      kind: "categorias",
      values: { name: "Robada", parentId: "", active: true },
    }),
  ).rejects.toMatchObject({ code: "P2025" });

  const product = await save(a, null);
  expect(await getProduct(b, product.id)).toBeNull();
  await expect(save(b, product.id)).rejects.toThrow("no existe");
});

test("un catálogo archivado se conserva donde ya se usa, pero no se elige de nuevo", async () => {
  const input = (active: boolean): CatalogValues => ({
    kind: "categorias",
    values: { name: "Herramienta", parentId: "", active },
  });
  const category = await saveCatalog(a, null, input(true));
  const product = await save(a, null, { categoryId: category.id });
  await saveCatalog(a, category.id, input(false));

  await save(a, product.id, { categoryId: category.id });
  await expect(save(a, null, { name: "Otro", categoryId: category.id })).rejects.toThrow(
    "archivada",
  );
  const labels = async (p?: ProductValues) =>
    (await productOptions(a, p)).categories.map((c) => c.label);
  expect(await labels()).toEqual([]);
  expect(await labels((await getProduct(a, product.id))!)).toEqual(["Herramienta"]);
});

test("los impuestos se reemplazan y la lista muestra ambos precios", async () => {
  const { taxes } = await productOptions(a);
  const product = await save(a, null);
  const list = async () => (await listProducts(a, { q: "marti", page: 1, filters: {} })).rows[0];
  expect(await list()).toMatchObject({ price: "$100.00", priceWithTaxes: "$116.00" });
  const zero = taxes.find((t) => t.rate === "0")!.value;
  await save(a, product.id, { taxIds: [zero, zero] });
  expect((await getProduct(a, product.id))!.taxIds).toEqual([zero]);
  expect(await list()).toMatchObject({ priceWithTaxes: "$100.00" });
});

test("categorías: hasta cuatro niveles, sin ciclos ni activas bajo archivadas", async () => {
  const put = (name: string, parentId = "", id: string | null = null, active = true) =>
    saveCatalog(a, id, { kind: "categorias", values: { name, parentId, active } });
  const one = await put("Bebidas");
  const two = await put("Refrescos", one.id);
  const three = await put("Cola", two.id);
  const four = await put("Lata", three.id);
  await expect(put("Quinto", four.id)).rejects.toThrow("hasta 4 niveles");
  await expect(put("Bebidas", four.id, one.id)).rejects.toThrow("dentro de sí misma");
  await expect(put("Bebidas", one.id, one.id)).rejects.toThrow("dentro de sí misma");
  // Mover una rama cuenta los niveles que trae debajo.
  const other = await put("Tienda");
  await expect(put("Bebidas", other.id, one.id)).rejects.toThrow("hasta 4 niveles");
  await expect(put("Refrescos", one.id)).rejects.toMatchObject({ code: "P2002" });
  await expect(put("Tienda")).rejects.toMatchObject({ code: "P2002" });
  await put("Cola", other.id);
  await expect(put("Refrescos", one.id, two.id, false)).rejects.toThrow("subcategorías");
  const theirs = await saveCatalog(b, null, {
    kind: "categorias",
    values: { name: "Ajena", parentId: "", active: true },
  });
  await expect(put("Robada", theirs.id)).rejects.toThrow("no existe");

  expect((await productOptions(a)).categories.map((c) => c.label)).toEqual([
    "Bebidas",
    "Bebidas / Refrescos",
    "Bebidas / Refrescos / Cola",
    "Bebidas / Refrescos / Cola / Lata",
    "Tienda",
    "Tienda / Cola",
  ]);
  expect((await parentCategories(a, two.id)).map((c) => c.label)).toEqual(["Bebidas", "Tienda"]);
  // El filtro de una categoría incluye lo que tiene debajo.
  const { name } = await save(a, null, { categoryId: four.id });
  const list = await listProducts(a, { q: "", page: 1, filters: { categoria: one.id } });
  expect(list.rows).toMatchObject([{ name, category: "Bebidas / Refrescos / Cola / Lata" }]);
});

test("mover dos categorías a la vez no forma un ciclo", async () => {
  const put = (name: string, parentId = "", id: string | null = null) =>
    saveCatalog(a, id, { kind: "categorias", values: { name, parentId, active: true } });
  const [x, y] = [await put("X"), await put("Y")];
  const results = await Promise.allSettled([put("X", y.id, x.id), put("Y", x.id, y.id)]);
  expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
});

test("lista ordenada e historial del producto", async () => {
  const product = await save(a, null);
  await save(a, product.id, { price: "150" });
  for (const sort of ["-nombre", "sku", "categoria", "-precio"])
    expect((await listProducts(a, { q: "", page: 1, filters: {}, sort })).total).toBe(1);
  const entries = await recordHistory(a, "product", product.id);
  expect(entries).toMatchObject([
    { did: "Modificó", user: "Admin", changes: [{ label: "Precio", from: "100", to: "150" }] },
    { did: "Creó", changes: [] },
  ]);
  expect(await recordHistory(await newCompany(), "product", product.id)).toEqual([]);
});

test("guarda el peso y el material especial, pero no en un servicio", async () => {
  const good = await save(a, null, { weightKg: "1.25", specialCargo: true });
  expect(await getProduct(a, good.id)).toMatchObject({ weightKg: "1.25", specialCargo: true });
  const service = await save(a, null, {
    name: "Flete",
    type: "SERVICE",
    weightKg: "1.25",
    specialCargo: true,
  });
  expect(await getProduct(a, service.id)).toMatchObject({ weightKg: "", specialCargo: false });
  const weight = (weightKg: string) =>
    productSchema.safeParse({ ...values, weightKg }).data?.weightKg;
  expect(["", "0", "-1", "0.00005", "0.0035"].map(weight)).toEqual([
    null,
    undefined,
    undefined,
    undefined,
    "0.0035",
  ]);
});

test("duplicar copia el producto sin sus claves ni lo archivado", async () => {
  const flour = await save(a, null, { name: "Harina" });
  const { id: categoryId } = await saveCatalog(a, null, {
    kind: "categorias",
    values: { name: "Panes", active: true },
  });
  const source = await save(a, null, {
    ...{ name: "Pan", type: "SERVICE", sku: "PAN", barcode: "750", categoryId },
    ingredients: [{ ingredientId: flour.id, quantity: "2" }],
    units: [{ name: "Caja", factor: "12" }],
  });
  await saveCatalog(a, categoryId, {
    kind: "categorias",
    values: { name: "Panes", active: false },
  });
  const copy = async (canPrice = true) =>
    copyProduct((await getProduct(a, source.id))!, await productOptions(a), canPrice);
  expect((await copy(false)).price).toBe("0.00");
  const { id } = await service.saveProduct(a, null, productSchema.parse(await copy()));
  const saved = (await getProduct(a, id))!;
  expect(saved).toMatchObject({
    ...{ name: "Copia de Pan", barcode: "", categoryId: "", price: "100.00", active: true },
    ...{ taxIds: values.taxIds, units: [{ name: "Caja", factor: "12" }] },
    ingredients: [{ ingredientId: flour.id, quantity: "2" }],
  });
  expect(saved.sku).not.toBe("PAN");
  expect(await getProduct(a, source.id)).toMatchObject({ sku: "PAN", barcode: "750" });
});
