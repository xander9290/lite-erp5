import { beforeEach, expect, test } from "vitest";
import type { Ctx } from "@/core/context";
import { db } from "@/core/db";
import { Decimal } from "@/core/money";
import { withImplied } from "@/core/permissions";
import * as queries from "@/modules/inventory/queries";
import { documentSchema, warehouseSchema, type DocumentValues } from "@/modules/inventory/schemas";
import * as service from "@/modules/inventory/service";
import { getProduct } from "@/modules/products/queries";
import { productSchema } from "@/modules/products/schemas";
import { saveProduct } from "@/modules/products/service";
import { newCompany } from "./helpers";

type Type = DocumentValues["type"];
type LineInput = Partial<DocumentValues["lines"][number]>;

let a: Ctx;
let main: string;
let other: string;

beforeEach(async () => {
  a = await newCompany();
  main = (await db.warehouse.findFirstOrThrow({ where: { companyId: a.companyId } })).id;
  other = (await service.saveWarehouse(a, null, warehouse("Sucursal"))).id;
});

const warehouse = (name: string, changes = {}) => ({
  name,
  branchId: a.branchId,
  pickSteps: 1,
  usesLocations: false,
  locations: [],
  allowNegative: false,
  active: true,
  ...changes,
});

let count = 0;
async function newProduct(
  ctx: Ctx,
  tracking: "NONE" | "LOT" | "SERIAL" = "NONE",
  { unit = "Pieza", type = "GOOD" as "GOOD" | "SERVICE" } = {},
) {
  const { companyId } = ctx;
  const { id: unitId } = await db.unit.findFirstOrThrow({ where: { companyId, name: unit } });
  const sku = `P${++count}`;
  return (
    await db.product.create({
      data: { companyId, sku, name: `Prod ${sku}`, type, unitId, tracking },
    })
  ).id;
}

const parse = (type: Type, lines: LineInput[], changes = {}) =>
  documentSchema.parse({
    type,
    warehouseId: main,
    toWarehouseId: type === "TRANSFER" ? other : "",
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
    ...changes,
  });

const draft = (type: Type, lines: LineInput[], changes = {}) =>
  service.saveDocument(a, null, parse(type, lines, changes));

async function post(type: Type, lines: LineInput[], changes = {}) {
  const { id } = await draft(type, lines, changes);
  await service.confirmDocument(a, id, true);
  return id;
}

const stock = async (productId: string, warehouseId?: string) =>
  (
    await db.stockMove.aggregate({ where: { productId, warehouseId }, _sum: { quantity: true } })
  )._sum.quantity?.toNumber() ?? 0;

const cost = async (id: string) =>
  (await db.product.findUniqueOrThrow({ where: { id } })).cost.toNumber();

test("solo el confirmado mueve existencias, y una sola vez", async () => {
  const p = await newProduct(a);
  const doc = await draft("IN", [{ productId: p, quantity: "10", unitCost: "5" }]);
  expect(doc.folio).toBe("MTZ/ENT/00001");
  expect(await stock(p)).toBe(0);
  await service.confirmDocument(a, doc.id);
  expect(await stock(p, main)).toBe(10);
  await expect(service.confirmDocument(a, doc.id)).rejects.toThrow("ya no es un borrador");
  await expect(service.saveDocument(a, doc.id, parse("IN", [{ productId: p }]))).rejects.toThrow(
    "Solo se puede editar un borrador",
  );
});

test("la salida no deja negativos, salvo que el almacén lo permita", async () => {
  const p = await newProduct(a);
  await post("IN", [{ productId: p, quantity: "3", unitCost: "5" }]);
  // Dos líneas del mismo producto se suman.
  const lines = [
    { productId: p, quantity: "2" },
    { productId: p, quantity: "2" },
  ];
  const { id } = await draft("OUT", lines);
  await expect(service.confirmDocument(a, id)).rejects.toThrow("hay 1 pza y se necesitan 2");
  expect(await stock(p)).toBe(3);
  await service.saveWarehouse(
    a,
    main,
    warehouse("Almacén principal", { branchId: a.branchId, allowNegative: true }),
  );
  await service.confirmDocument(a, id);
  expect(await stock(p)).toBe(-1);
  // Una entrada que no alcanza a cubrir el faltante se acepta.
  await service.saveWarehouse(a, main, warehouse("Almacén principal"));
  await post("IN", [{ productId: p, quantity: "1", unitCost: "8" }]);
  expect(await stock(p)).toBe(0);
  expect(await cost(p)).toBe(8);
});

test("costo promedio ponderado", async () => {
  const p = await newProduct(a);
  await post("IN", [{ productId: p, quantity: "10", unitCost: "10" }]);
  const second = await post("IN", [{ productId: p, quantity: "30", unitCost: "20" }]);
  expect(await cost(p)).toBe(17.5);
  await post("OUT", [{ productId: p, quantity: "5" }]);
  expect(await cost(p)).toBe(17.5);
  // Sin costo capturado, entra al promedio.
  await post("IN", [{ productId: p, quantity: "5" }]);
  expect(await cost(p)).toBe(17.5);
  await service.cancelDocument(a, second, true);
  // 40 × 17.5 − 30 × 20 = 100, entre 10 piezas.
  expect(await stock(p)).toBe(10);
  expect(await cost(p)).toBe(10);
});

test("al agotarse conserva su costo y la siguiente entrada pone el nuevo", async () => {
  const p = await newProduct(a);
  await post("IN", [{ productId: p, quantity: "4", unitCost: "25" }]);
  await post("OUT", [{ productId: p, quantity: "4" }]);
  expect([await stock(p), await cost(p)]).toEqual([0, 25]);
  await post("IN", [{ productId: p, quantity: "2", unitCost: "30" }]);
  expect(await cost(p)).toBe(30);
});

test("avisa de entradas con costo cero", async () => {
  const p = await newProduct(a);
  const { id } = await draft("IN", [{ productId: p }]);
  await expect(service.confirmDocument(a, id)).rejects.toThrow("costo cero");
  expect(await stock(p)).toBe(0);
  await service.confirmDocument(a, id, true);
  expect(await stock(p)).toBe(1);
});

test("el traspaso mueve sin cambiar el costo, y se puede revertir", async () => {
  const p = await newProduct(a);
  await post("IN", [{ productId: p, quantity: "10", unitCost: "10" }]);
  const id = await post("TRANSFER", [{ productId: p, quantity: "10" }], { reason: "" });
  expect([await stock(p, main), await stock(p, other)]).toEqual([0, 10]);
  await post("OUT", [{ productId: p, quantity: "6" }], { warehouseId: other });
  await expect(service.cancelDocument(a, id, true)).rejects.toThrow("hay 4 pza y se necesitan 10");
  await post("IN", [{ productId: p, quantity: "6", unitCost: "30" }], { warehouseId: other });
  expect(await cost(p)).toBe(22);
  await service.cancelDocument(a, id, true);
  expect([await stock(p, main), await stock(p, other)]).toEqual([10, 0]);
  expect(await cost(p)).toBe(22);
});

test("el ajuste registra la diferencia contra lo contado al confirmar", async () => {
  const [p, q] = [await newProduct(a), await newProduct(a)];
  await post("IN", [
    { productId: p, quantity: "10", unitCost: "4" },
    { productId: q, quantity: "2", unitCost: "4" },
  ]);
  const { id } = await draft("ADJUST", [
    { productId: p, quantity: "7" },
    { productId: q, quantity: "2" },
  ]);
  await post("OUT", [{ productId: p, quantity: "1" }]);
  await service.confirmDocument(a, id);
  expect([await stock(p), await stock(q)]).toEqual([7, 2]);
  const moves = await db.stockMove.findMany({ where: { documentId: id } });
  expect(moves.map((m) => m.quantity.toNumber())).toEqual([-2]);
  await post("ADJUST", [{ productId: p, quantity: "0" }]);
  expect(await stock(p)).toBe(0);
});

test("cancelar pide confirmación, revierte y no se repite", async () => {
  const p = await newProduct(a);
  const id = await post("IN", [{ productId: p, quantity: "4", unitCost: "1" }]);
  await expect(service.cancelDocument(a, id)).rejects.toThrow("se revertirán");
  await service.cancelDocument(a, id, true);
  expect(await stock(p)).toBe(0);
  expect(await db.stockMove.count({ where: { documentId: id } })).toBe(2);
  await expect(service.cancelDocument(a, id, true)).rejects.toThrow("ya está cancelado");
  const { id: draftId } = await draft("IN", [{ productId: p }]);
  await service.cancelDocument(a, draftId, true);
  await expect(service.confirmDocument(a, draftId)).rejects.toThrow("ya no es un borrador");
});

test("lotes: exigen código, caducidad consistente y nunca quedan negativos", async () => {
  const p = await newProduct(a, "LOT");
  await expect(draft("IN", [{ productId: p }])).rejects.toThrow("escribe el lote");
  await post("IN", [
    { productId: p, quantity: "5", lotCode: "a1", expiresAt: "2027-01-31", unitCost: "1" },
    { productId: p, quantity: "5", lotCode: "B2", unitCost: "1" },
  ]);
  await expect(
    post("IN", [{ productId: p, lotCode: "A1", expiresAt: "2027-02-28" }]),
  ).rejects.toThrow("ya existe con caducidad 31/01/2027");
  await expect(post("OUT", [{ productId: p, lotCode: "ZZ" }])).rejects.toThrow("no existe el lote");
  await service.saveWarehouse(
    a,
    main,
    warehouse("Almacén principal", { branchId: a.branchId, allowNegative: true }),
  );
  await expect(post("OUT", [{ productId: p, quantity: "6", lotCode: "A1" }])).rejects.toThrow(
    "hay 5 pza de ese lote",
  );
  await post("OUT", [{ productId: p, quantity: "5", lotCode: "A1" }]);
  await post("ADJUST", [{ productId: p, quantity: "3", lotCode: "B2" }]);
  const detail = await queries.getProductStock(a, p);
  expect(detail!.lots.map((l) => [l.code, l.quantity])).toEqual([["B2", "3 pza"]]);
});

test("una serie es una pieza y existe en un solo almacén", async () => {
  const p = await newProduct(a, "SERIAL");
  await expect(draft("IN", [{ productId: p, quantity: "2", lotCode: "S1" }])).rejects.toThrow(
    "una sola pieza",
  );
  await post("IN", [{ productId: p, lotCode: "S1", unitCost: "1" }]);
  await expect(
    post("IN", [{ productId: p, lotCode: "S1" }], { warehouseId: other }),
  ).rejects.toThrow("ya está en existencia");
  await post("TRANSFER", [{ productId: p, lotCode: "S1" }]);
  await post("OUT", [{ productId: p, lotCode: "S1" }], { warehouseId: other });
  // Una devolución la puede traer de vuelta.
  await post("IN", [{ productId: p, lotCode: "S1" }]);
  expect(await stock(p, main)).toBe(1);
});

test("valida producto, unidad y datos del documento", async () => {
  const [piece, kilo, service_, lotless] = [
    await newProduct(a),
    await newProduct(a, "NONE", { unit: "Kilogramo" }),
    await newProduct(a, "NONE", { type: "SERVICE" }),
    await newProduct(a),
  ];
  await expect(draft("IN", [{ productId: piece, quantity: "1.5" }])).rejects.toThrow("enteras");
  await draft("IN", [{ productId: kilo, quantity: "1.5" }]);
  await expect(draft("IN", [{ productId: service_ }])).rejects.toThrow("es un servicio");
  await expect(draft("IN", [{ productId: lotless, lotCode: "X" }])).rejects.toThrow(
    "no lleva lotes",
  );
  expect(() => parse("IN", [])).toThrow("al menos un producto");
  expect(() => parse("IN", [{ productId: piece }], { reason: " " })).toThrow("motivo");
  expect(() => parse("OUT", [{ productId: piece, quantity: "0" }])).toThrow("mayor que cero");
  expect(() => parse("TRANSFER", [{ productId: piece }], { toWarehouseId: main })).toThrow(
    "distinto",
  );
  expect(() => parse("ADJUST", [{ productId: piece }, { productId: piece }])).toThrow("otra línea");
});

test("dos salidas simultáneas no venden la misma pieza", async () => {
  const [p, q] = [await newProduct(a), await newProduct(a)];
  const lines = [{ productId: p }, { productId: q }];
  await post(
    "IN",
    lines.map((l) => ({ ...l, unitCost: "1" })),
  );
  const docs = await Promise.all([draft("OUT", lines), draft("OUT", [...lines].reverse())]);
  const results = await Promise.allSettled(docs.map((d) => service.confirmDocument(a, d.id)));
  expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
  expect([await stock(p), await stock(q)]).toEqual([0, 0]);
});

test("tipo, unidad y seguimiento se congelan con el primer movimiento", async () => {
  const p = await newProduct(a);
  const values = (await getProduct(a, p))!;
  const save = (changes = {}) =>
    saveProduct(a, p, productSchema.parse({ ...values, ...changes }), true);
  await save({ tracking: "LOT" });
  await save({ tracking: "NONE" });
  await post("IN", [{ productId: p, unitCost: "1" }]);
  await expect(save({ tracking: "LOT" })).rejects.toThrow("ya tiene movimientos");
  await expect(save({ type: "SERVICE" })).rejects.toThrow("ya tiene movimientos");
  await save({ name: "Otro nombre" });
  expect(await cost(p)).toBe(1);
});

test("un almacén con existencias, o el último, no se archiva", async () => {
  const p = await newProduct(a);
  await post("IN", [{ productId: p, unitCost: "1" }]);
  const archive = (id: string, name: string) =>
    service.saveWarehouse(a, id, warehouse(name, { active: false }));
  await expect(archive(main, "Almacén principal")).rejects.toThrow("Tiene existencias");
  await archive(other, "Sucursal");
  await expect(draft("TRANSFER", [{ productId: p }])).rejects.toThrow("archivado");
  await post("OUT", [{ productId: p }]);
  await expect(archive(main, "Almacén principal")).rejects.toThrow("al menos un almacén");
});

test("sin permiso de costos no se ven ni se pierden", async () => {
  const p = await newProduct(a);
  const limited = { ...a, permissions: ["stock.read", "stock.write"] };
  const { id } = await draft("IN", [{ productId: p, quantity: "2", unitCost: "7" }]);
  const seen = (await queries.getDocument(limited, id))!.values;
  expect(seen.lines[0].unitCost).toBe("");
  const lines = [{ ...seen.lines[0], quantity: "3", unitCost: "999" }];
  await service.saveDocument(limited, id, documentSchema.parse({ ...seen, lines }));
  await expect(
    service.cancelDocument(limited, await post("IN", [{ productId: p, unitCost: "7" }]), true),
  ).rejects.toThrow("No tienes permiso");
  await service.confirmDocument(a, id);
  expect(await cost(p)).toBe(7);
  const list = await queries.listStock(limited, { q: "", page: 1, filters: {} });
  expect(list.rows[0].cost).toBeUndefined();
  expect(withImplied(["stock.confirm"])).toEqual(["stock.read", "stock.confirm"]);
});

test("existencias: mínimos, filtros y búsqueda", async () => {
  const [p, q] = [await newProduct(a), await newProduct(a)];
  await post("IN", [{ productId: p, quantity: "5", unitCost: "2" }]);
  await service.saveMinimums(a, p, { minimums: { [main]: "6", [other]: "" }, locations: {} });
  const list = async (filters = {}, text = "") =>
    (await queries.listStock(a, { q: text, page: 1, filters })).rows;
  expect(await list()).toHaveLength(4);
  expect(await list({ estado: "con" })).toMatchObject([
    { productId: p, quantity: "5 pza", minimum: "6", alert: true, value: "$10.00" },
  ]);
  expect(await list({ estado: "bajo" })).toHaveLength(1);
  expect(await list({ almacen: other })).toHaveLength(2);
  expect(await list({}, "%")).toHaveLength(0);
  const skus = await db.product.findMany({ where: { id: { in: [p, q] } }, select: { sku: true } });
  const kept = async (tags: string[], filters = {}) =>
    (await queries.listStock(a, { q: "", tags, page: 1, filters })).total;
  expect(await kept([skus[0].sku])).toBe(2);
  expect(await kept(skus.map((s) => s.sku))).toBe(4);
  expect(
    await kept(
      skus.map((s) => s.sku),
      { almacen: other },
    ),
  ).toBe(2);
  expect((await queries.listMoves(a, p, { q: "", page: 1, filters: {} })).rows).toMatchObject([
    { folio: expect.stringMatching(/ENT\/00001$/), quantity: "+5" },
  ]);
  await expect(
    service.saveMinimums(a, q, { minimums: { [main]: "1.5" }, locations: {} }),
  ).rejects.toThrow("enteras");
});

const place = (code: string, changes = {}) => ({
  id: "",
  code,
  description: "",
  active: true,
  ...changes,
});

/** Enciende las ubicaciones del almacén principal y devuelve sus ids, en el orden dado. */
async function locate(...codes: string[]) {
  const { branchId } = a;
  const locations = codes.map((c) => place(c));
  await service.saveWarehouse(
    a,
    main,
    warehouse("Almacén principal", { branchId, usesLocations: true, locations }),
  );
  const rows = await db.location.findMany({ where: { warehouseId: main } });
  return codes.map((c) => rows.find((l) => l.code === c)!.id);
}

/** Lo que hay por ubicación; "" es sin ubicación. */
const spots = async (productId: string) =>
  Object.fromEntries(
    (await queries.getProductLocations(a, productId))!.rows.map((r) => [
      r.code + (r.lotCode && `/${r.lotCode}`),
      Number(r.quantity.split(" ")[0]),
    ]),
  );

test("ubicaciones: entra a la habitual y sale en el orden del almacén", async () => {
  const p = await newProduct(a);
  await post("IN", [{ productId: p, quantity: "3", unitCost: "1" }]);
  expect(await queries.getProductLocations(a, p)).toBeNull();
  const [a10, a2] = await locate("A-10", "A-2");
  expect(await spots(p)).toEqual({ "": 3 });
  await service.saveMinimums(a, p, { minimums: {}, locations: { [main]: a10 } });
  await post("IN", [
    { productId: p, quantity: "5", unitCost: "4" },
    { productId: p, quantity: "2", unitCost: "4", locationId: a2 },
  ]);
  expect(await spots(p)).toEqual({ "A-2": 2, "A-10": 5, "": 3 });
  const average = await cost(p);
  const out = await post("OUT", [{ productId: p, quantity: "8" }]);
  expect(await spots(p)).toEqual({ "": 2 });
  expect(await cost(p)).toBe(average);
  // Cancelar regresa cada pieza a su lugar.
  await service.cancelDocument(a, out, true);
  expect(await spots(p)).toEqual({ "A-2": 2, "A-10": 5, "": 3 });
  await expect(post("OUT", [{ productId: p, quantity: "3", locationId: a2 }])).rejects.toThrow(
    "en A-2 hay 2 pza y se necesitan 3",
  );

  const list = async (text: string) =>
    (await queries.listStock(a, { q: text, page: 1, filters: {}, sort: "ubicacion" })).rows;
  expect(await list("a-10")).toMatchObject([{ productId: p, location: "A-10, A-2" }]);
  const line = (n: number) => ({ productId: p, lotCode: null, quantity: new Decimal(n) });
  const plan = await queries.pickPlan(a, main, [line(3), line(6)]);
  // La segunda línea sigue donde terminó la primera; lo que falta, sin ubicación.
  expect(plan!.map((l) => l.map((x) => [x.code, x.quantity.toNumber()]))).toEqual([
    [
      ["A-2", 2],
      ["A-10", 1],
    ],
    [
      ["A-10", 4],
      ["", 2],
    ],
  ]);
  expect(await queries.pickPlan(a, other, [line(1)])).toBeNull();
});

test("mover de ubicación no cambia la existencia ni depende de lo apartado", async () => {
  const p = await newProduct(a, "LOT");
  const [a1, b1] = await locate("A-1", "B-1");
  await post("IN", [
    { productId: p, quantity: "4", lotCode: "L1", unitCost: "1", locationId: a1 },
    { productId: p, quantity: "4", lotCode: "L2", unitCost: "1" },
  ]);
  const move = (locationId: string, toLocationId: string, quantity: string, lotCode = "L1") =>
    service.relocate(a, {
      productId: p,
      warehouseId: main,
      locationId,
      toLocationId,
      quantity,
      lotCode,
    });
  const { id } = await move(a1, b1, "3");
  await move("", b1, "4", "L2");
  expect(await spots(p)).toEqual({ "A-1/L1": 1, "B-1/L1": 3, "B-1/L2": 4 });
  expect(await stock(p, main)).toBe(8);
  await expect(move(a1, b1, "2")).rejects.toThrow("en A-1 hay 1 pza de ese lote");
  await expect(move("", b1, "1")).rejects.toThrow("sin ubicación hay 0");
  await expect(move(a1, a1, "1")).rejects.toThrow("distinta");
  await service.cancelDocument(a, id, true);
  expect(await spots(p)).toEqual({ "A-1/L1": 4, "B-1/L2": 4 });
  const same = { toWarehouseId: main };
  expect(() =>
    parse("TRANSFER", [{ productId: p, locationId: a1, toLocationId: a1 }], same),
  ).toThrow("ubicación distinta");
});

test("cancelar una entrada ya acomodada la toma de donde esté", async () => {
  const p = await newProduct(a);
  const [a1, b1] = await locate("A-1", "B-1");
  const id = await post("IN", [{ productId: p, quantity: "4", unitCost: "1", locationId: a1 }]);
  const base = { productId: p, warehouseId: main, lotCode: "" };
  await service.relocate(a, { ...base, locationId: a1, toLocationId: b1, quantity: "3" });
  await service.cancelDocument(a, id, true);
  expect(await spots(p)).toEqual({});
});

test("el ajuste cuenta cada ubicación por separado", async () => {
  const p = await newProduct(a);
  const [a1, b1] = await locate("A-1", "B-1");
  await post("IN", [
    { productId: p, quantity: "5", unitCost: "1", locationId: a1 },
    { productId: p, quantity: "2", unitCost: "1" },
  ]);
  await post("ADJUST", [
    { productId: p, quantity: "4", locationId: a1 },
    { productId: p, quantity: "1", locationId: b1 },
  ]);
  expect(await spots(p)).toEqual({ "A-1": 4, "B-1": 1, "": 2 });
  const { id } = await draft("ADJUST", [{ productId: p, quantity: "0" }]);
  await expect(service.confirmDocument(a, id)).rejects.toThrow("solo se cuenta lo que no tiene");
  await service.confirmDocument(a, id, true);
  expect(await spots(p)).toEqual({ "A-1": 4, "B-1": 1 });
  // Sin usar ubicaciones se cuenta todo el almacén.
  await service.saveWarehouse(a, main, {
    ...warehouse("Almacén principal"),
    locations: (await queries.getWarehouse(a, main))!.locations,
  });
  await post("ADJUST", [{ productId: p, quantity: "3" }]);
  expect(await stock(p, main)).toBe(3);
});

test("una ubicación nunca queda en negativo; el faltante va sin ubicación", async () => {
  const p = await newProduct(a);
  const [a1] = await locate("A-1");
  await db.warehouse.update({ where: { id: main }, data: { allowNegative: true } });
  await service.saveMinimums(a, p, { minimums: {}, locations: { [main]: a1 } });
  await post("IN", [{ productId: p, quantity: "2", unitCost: "1" }]);
  await post("OUT", [{ productId: p, quantity: "5" }]);
  expect(await spots(p)).toEqual({ "": -3 });
  // Lo primero que entra cubre el faltante, aunque se indique dónde.
  await post("IN", [{ productId: p, quantity: "10", unitCost: "1", locationId: a1 }]);
  expect(await spots(p)).toEqual({ "A-1": 7 });
});

test("catálogo de ubicaciones: no se quita la usada ni se archiva con existencias", async () => {
  const p = await newProduct(a);
  const [a1, b1] = await locate("A-1", "B-1");
  await post("IN", [{ productId: p, unitCost: "1", locationId: a1 }]);
  const save = (...locations: ReturnType<typeof place>[]) =>
    service.saveWarehouse(
      a,
      main,
      warehouse("Almacén principal", { usesLocations: true, locations }),
    );
  await expect(save(place("B-1", { id: b1 }))).rejects.toThrow("A-1 ya se usó");
  await expect(save(place("A-1", { id: a1, active: false }))).rejects.toThrow("tiene existencias");
  await save(place("A-01", { id: a1 }));
  expect((await queries.getWarehouse(a, main))!.locations.map((l) => l.code)).toEqual(["A-01"]);
  await post("OUT", [{ productId: p }]);
  await save(place("A-01", { id: a1, active: false }));
  expect(await queries.locationOptions(a)).toEqual([]);
  await expect(draft("IN", [{ productId: p, locationId: a1 }])).rejects.toThrow("archivada");
  await expect(
    draft("IN", [{ productId: p, locationId: a1 }], { warehouseId: other }),
  ).rejects.toThrow("no es de ese almacén");
  const values = { ...warehouse("X"), pickSteps: "1" as const };
  const locations = [place("c-1"), place("C-1 ")];
  expect(() => warehouseSchema.parse({ ...values, locations })).toThrow("otra línea");
});

test("una ubicación se crea y se edita desde su pantalla, sin tocar las demás", async () => {
  const p = await newProduct(a);
  const q = await newProduct(a, "LOT");
  const [a10] = await locate("A-10", "B-1");
  const values = { warehouseId: main, code: "A-2", description: "Anaquel", active: true };
  const { id } = await service.saveLocation(a, null, values);
  const list = async (filters = {}, text = "") =>
    (await queries.listLocations(a, { q: text, page: 1, filters })).rows.map((l) => l.code);
  expect(await list()).toEqual(["A-2", "A-10", "B-1"]);
  expect(await list({}, "anaq")).toEqual(["A-2"]);
  expect(await list({ almacen: other })).toEqual([]);

  await expect(service.saveLocation(a, null, values)).rejects.toThrow("ya tiene una ubicación A-2");
  await expect(service.saveLocation(a, a10, values)).rejects.toThrow("ya tiene una ubicación A-2");
  await expect(service.saveLocation(a, null, { ...values, warehouseId: other })).rejects.toThrow(
    "no usa ubicaciones",
  );
  const b = await newCompany();
  await expect(service.saveLocation(b, id, values)).rejects.toThrow("no existe");
  await expect(service.saveLocation(b, null, values)).rejects.toThrow("no existe");
  expect(await queries.getLocation(b, id)).toBeNull();
  expect(await queries.getLocationStock(b, id)).toBeNull();

  await post("IN", [
    { productId: p, quantity: "3", unitCost: "1", locationId: id },
    { productId: q, quantity: "2", lotCode: "L1", unitCost: "1", locationId: id },
    { productId: q, quantity: "1", lotCode: "L2", unitCost: "1", locationId: id },
    { productId: p, quantity: "5", unitCost: "1", locationId: a10 },
  ]);
  const stock = (await queries.getLocationStock(a, id))!;
  expect(stock.products).toBe(2);
  expect(stock.rows.map((r) => [r.productId, r.lotCode, r.quantity])).toEqual([
    [p, "", "3"],
    [q, "L1", "2"],
    [q, "L2", "1"],
  ]);

  await expect(service.saveLocation(a, id, { ...values, active: false })).rejects.toThrow(
    "tiene existencias",
  );
  // El almacén que llegue al editar se ignora.
  await service.saveLocation(a, id, { ...values, code: "A-3", warehouseId: other });
  expect(await queries.getLocation(a, id)).toMatchObject({ code: "A-3", warehouseId: main });
  expect(await list()).toEqual(["A-3", "A-10", "B-1"]);
});

test("una empresa no toca el inventario de otra", async () => {
  const b = await newCompany();
  const theirs = await newProduct(b);
  const mine = await newProduct(a);
  const { id } = await draft("IN", [{ productId: mine, unitCost: "1" }]);
  await expect(draft("IN", [{ productId: theirs }])).rejects.toThrow("no existe");
  await expect(service.confirmDocument(b, id)).rejects.toThrow("no existe");
  await expect(service.cancelDocument(b, id, true)).rejects.toThrow("no existe");
  await expect(service.saveDocument(b, null, parse("IN", [{ productId: theirs }]))).rejects.toThrow(
    "almacén no existe",
  );
  await expect(
    service.saveMinimums(b, theirs, { minimums: { [main]: "1" }, locations: {} }),
  ).rejects.toThrow("no existe");
  expect(await queries.getDocument(b, id)).toBeNull();
  expect(await queries.getProductStock(b, mine)).toBeNull();
});

test("listas de inventario: orden y fechas", async () => {
  const page = { q: "", page: 1, filters: {} };
  for (const name of ["producto", "sku", "almacen", "existencia", "minimo", "costo", "valor"])
    for (const sort of [name, `-${name}`]) await queries.listStock(a, { ...page, sort });
  for (const sort of ["folio", "fecha", "-fecha", "almacen"])
    await queries.listDocuments(a, { ...page, sort });
  const old = { ...page, from: "2020-01-01", to: "2020-01-31" };
  expect((await queries.listDocuments(a, old)).total).toBe(0);
});
