import { beforeEach, expect, test } from "vitest";
import type { Ctx } from "@/core/context";
import { db } from "@/core/db";
import { importProducts, importTemplate } from "@/modules/products/import";
import { getProduct } from "@/modules/products/queries";
import { catalogSchema } from "@/modules/products/schemas";
import { saveCatalog } from "@/modules/products/service";
import { newCompany } from "./helpers";

let a: Ctx;
beforeEach(async () => {
  a = await newCompany();
});

const HEADER = ["Nombre", "SKU", "Tipo", "Unidad", "Precio"];
const run = (rows: string[][], save = true, ctx = a) => importProducts(ctx, rows, save);
const bySku = async (sku: string, ctx = a) => {
  const { id } = await db.product.findFirstOrThrow({ where: { companyId: ctx.companyId, sku } });
  return (await getProduct(ctx, id))!;
};
const count = () => db.product.count({ where: { companyId: a.companyId } });

test("revisa sin guardar y luego crea los productos", async () => {
  const rows = [
    ["nombre ", "sku", "TIPO", "unidad", "Precio", "Código de barras", "Otra"],
    ["Martillo", "m-1", "bien", "PZA", "$1,500.5", "0012", "x"],
    ["Flete", "", "Servicio", "servicio", "10", "", ""],
    ["", "", "", "", "", "", ""],
  ];
  const review = await run(rows, false);
  expect(review).toMatchObject({ saved: false, unused: ["Otra"] });
  expect(review.rows).toMatchObject([
    { line: 2, name: "Martillo", status: "new" },
    { line: 3, name: "Flete", status: "new" },
  ]);
  expect(await count()).toBe(0);

  expect((await run(rows)).saved).toBe(true);
  const product = await bySku("M-1");
  expect(product).toMatchObject({ type: "GOOD", price: "1500.50", barcode: "0012", isSold: true });
  expect(product.taxIds).toHaveLength(1);
  // La revisión no gastó ningún folio.
  expect((await bySku("PROD-00001")).name).toBe("Flete");
});

test("actualiza por SKU solo lo escrito y se salta lo que no cambia", async () => {
  await run([HEADER, ["Uno", "A", "Bien", "Pieza", "10"], ["Dos", "B", "Bien", "Pieza", "20"]]);
  const logs = () => db.auditLog.count({ where: { companyId: a.companyId, entity: "product" } });
  const before = await logs();
  const result = await run([HEADER, ["", "a", "", "", "12"], ["Dos", "B", "Bien", "pza", "20.00"]]);
  expect(result.rows).toMatchObject([
    { name: "Uno", status: "update", changes: ["Precio"] },
    { status: "same", changes: [] },
  ]);
  expect(await bySku("A")).toMatchObject({ name: "Uno", price: "12.00", type: "GOOD" });
  expect(await logs()).toBe(before + 1);
});

test("con un error no guarda ninguno y dice cuál es", async () => {
  const result = await run([
    HEADER,
    ["Bueno", "OK", "Bien", "Pieza", "10"],
    ["Sin unidad", "X1", "Bien", "", "10"],
    ["Otra unidad", "X2", "Bien", "Barril", "10"],
    ["Precio", "X3", "Bien", "Pieza", "diez"],
    ["Repetido", "ok", "Bien", "Pieza", "10"],
    ["Sin tipo", "X4", "", "Pieza", "10"],
  ]);
  expect(result.saved).toBe(false);
  expect(result.rows.map((r) => r.error)).toEqual([
    undefined,
    "Unidad: Elige una unidad.",
    'Unidad: "Barril" no existe.',
    "Precio: Escribe un precio válido, como 1500.50.",
    "El SKU OK ya está en la fila 2.",
    "Tipo: Elige un tipo.",
  ]);
  expect(await count()).toBe(0);
});

test("avisa del precio en cero y de los nombres repetidos, sin impedir guardar", async () => {
  const result = await run([
    HEADER,
    ["Clavo", "C1", "Bien", "Pieza", ""],
    ["clavo", "C2", "Bien", "Pieza", "1"],
  ]);
  expect(result.saved).toBe(true);
  expect(result.rows[0].warning).toContain("cero");
  expect(result.rows[1].warning).toContain("C1");
});

test("reconoce categorías, impuestos y campos personalizados", async () => {
  const category = (name: string, parentId = "") =>
    saveCatalog(
      a,
      null,
      catalogSchema.parse({ kind: "categorias", values: { name, parentId, active: true } }),
    );
  const child = await category("Refrescos", (await category("Bebidas")).id);
  const field = await db.customField.create({
    data: { companyId: a.companyId, entity: "PRODUCT", label: "Alta", type: "DATE", position: 1 },
  });
  const header = [...HEADER, "Categoria", "Impuestos", "Alta"];
  await run([
    header,
    ["Cola", "R1", "Bien", "Pieza", "10", "bebidas/refrescos", "IVA 0%", "5/1/2027"],
    ["Agua", "R2", "Bien", "Pieza", "10", "", "ninguno", ""],
  ]);
  const product = await bySku("R1");
  const zero = await db.tax.findFirstOrThrow({ where: { companyId: a.companyId, rate: 0 } });
  expect(product).toMatchObject({
    categoryId: child.id,
    taxIds: [zero.id],
    custom: { [field.id]: "2027-01-05" },
  });
  expect((await bySku("R2")).taxIds).toEqual([]);
  expect((await importTemplate(a)).find((c) => c.label === "Categoría")?.options).toContain(
    "Bebidas / Refrescos",
  );
});

test("sin permiso de precios no los cambia y lo dice", async () => {
  await run([HEADER, ["Uno", "A", "Bien", "Pieza", "10"]]);
  const clerk = { ...a, permissions: ["product.read", "product.write"] } as Ctx;
  const result = await run([HEADER, ["Nuevo nombre", "A", "", "", "99"]], true, clerk);
  expect(result.unused).toEqual(["Precio"]);
  expect(await bySku("A")).toMatchObject({ name: "Nuevo nombre", price: "10.00" });
});

test("el SKU de otra empresa no se toca, y los encabezados son obligatorios", async () => {
  const b = await newCompany();
  await run([HEADER, ["Suyo", "A", "Bien", "Pieza", "10"]], true, b);
  const result = await run([HEADER, ["Mío", "A", "Bien", "Pieza", "20"]]);
  expect(result.rows[0].status).toBe("new");
  expect((await bySku("A", b)).name).toBe("Suyo");
  await expect(run([["Martillo", "A"], ["x", "y"]])).rejects.toThrow("encabezados");
  await expect(run([["SKU", "sku"], ["x", "y"]])).rejects.toThrow("dos veces");
});
