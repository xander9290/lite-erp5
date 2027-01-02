import { beforeEach, expect, test } from "vitest";
import type { Ctx } from "@/core/context";
import { addDays, today } from "@/core/dates";
import { db } from "@/core/db";
import { myMembershipId } from "@/modules/admin/queries";
import { cancelDocument, saveWarehouse } from "@/modules/inventory/service";
import * as inventory from "@/modules/inventory/service";
import { documentSchema } from "@/modules/inventory/schemas";
import { adjustPriceList } from "@/modules/price-lists/service";
import * as queries from "@/modules/sales/queries";
import { collectSchema, paymentSchema, saleSchema, type SaleValues } from "@/modules/sales/schemas";
import { saveCatalog } from "@/modules/products/service";
import * as service from "@/modules/sales/service";
import { newCompany } from "./helpers";

type LineInput = Partial<SaleValues["lines"][number]>;

let a: Ctx;
let me: string;
let warehouse: string;
let list: string;
let counter: string;
let customer: string;
let product: string;

beforeEach(async () => {
  a = await newCompany();
  const { companyId } = a;
  me = await myMembershipId(a);
  warehouse = (await db.warehouse.findFirstOrThrow({ where: { companyId } })).id;
  counter = (
    await db.shippingMethod.create({
      data: { companyId: a.companyId, name: "Mostrador", type: "IN_STORE" },
    })
  ).id;
  list = (await db.priceList.create({ data: { companyId, name: "Mayoreo", discount: 10 } })).id;
  customer = await newCustomer();
  product = await newProduct();
  await receive(product, "10");
});

const newCustomer = async (data = {}) =>
  (
    await db.contact.create({
      data: {
        companyId: a.companyId,
        name: "Cliente",
        isCustomer: true,
        priceListId: list,
        ...data,
      },
    })
  ).id;

let count = 0;
/** Cuesta 60 y se vende en 100 más IVA. */
async function newProduct({
  unit = "Pieza",
  ...data
}: { unit?: string; [k: string]: unknown } = {}) {
  const { companyId } = a;
  const { id: unitId } = await db.unit.findFirstOrThrow({ where: { companyId, name: unit } });
  const tax = await db.tax.findFirstOrThrow({ where: { companyId, isDefault: true } });
  const sku = `V${++count}`;
  const { id } = await db.product.create({
    data: { companyId, sku, name: `Prod ${sku}`, type: "GOOD", unitId, price: 100, ...data },
  });
  await db.productTax.create({ data: { companyId, productId: id, taxId: tax.id } });
  return id;
}

async function receive(productId: string, quantity: string, line = {}) {
  const input = documentSchema.parse({
    type: "IN",
    warehouseId: warehouse,
    toWarehouseId: "",
    reason: "Compra",
    lines: [
      {
        productId,
        productLabel: "",
        quantity,
        lotCode: "",
        expiresAt: "",
        unitCost: "60",
        locationId: "",
        toLocationId: "",
        ...line,
      },
    ],
  });
  const { id } = await inventory.saveDocument(a, null, input);
  await inventory.confirmDocument(a, id, true);
}

const parse = (lines: LineInput[], changes = {}) =>
  saleSchema.parse({
    customerId: customer,
    customerLabel: "",
    warehouseId: warehouse,
    salespersonId: me,
    attendedById: me,
    date: "2026-12-29",
    cfdiUse: "",
    shippingMethodId: counter,
    deliveryAddressId: "",
    notes: "",
    lines: lines.map((l) => ({
      productId: product,
      productLabel: "",
      quantity: "1",
      source: list,
      unitPrice: "",
      discount: "",
      lotCode: "",
      ...l,
    })),
    ...changes,
  });

const draft = (lines: LineInput[], changes = {}, ctx = a) =>
  service.saveSale(ctx, null, parse(lines, changes));

async function sell(lines: LineInput[], changes = {}) {
  const { id } = await draft(lines, changes);
  await service.confirmSale(a, id, true);
  return id;
}

const get = (id: string) =>
  db.sale.findUniqueOrThrow({
    where: { id },
    include: { lines: { orderBy: { position: "asc" } }, payments: true, returns: true },
  });

const stock = async (productId = product) =>
  (
    await db.stockMove.aggregate({ where: { productId }, _sum: { quantity: true } })
  )._sum.quantity!.toNumber();

const payment = (amount: string) =>
  paymentSchema.parse({ amount, date: "2026-12-29", method: "CASH", reference: "" });

const limited = (...permissions: string[]): Ctx => ({
  ...a,
  permissions: ["sale.read", "sale.write", "sale.confirm", ...permissions],
});

test("confirmar descuenta mercancía, calcula importes y usa el código de la sucursal", async () => {
  const { id, folio } = await draft([{ quantity: "2" }]);
  expect(folio).toBe("MTZ/VTA/00001");
  expect(await stock()).toBe(10);
  await service.confirmSale(a, id);
  const sale = await get(id);
  // 2 × 90 = 180, más 16 %.
  expect([sale.subtotal, sale.total, sale.balance].map(Number)).toEqual([180, 208.8, 208.8]);
  expect(sale.lines[0]).toMatchObject({ source: "LIST", sourceName: "Mayoreo" });
  expect(Number(sale.lines[0].unitCost)).toBe(60);
  expect(await stock()).toBe(8);
  await expect(service.confirmSale(a, id)).rejects.toThrow("ya no es un borrador");
  await expect(service.saveSale(a, id, parse([{}]))).rejects.toThrow("Solo se puede editar");
  // La salida de inventario no se cancela por su cuenta.
  await expect(cancelDocument(a, sale.stockDocumentId!, true)).rejects.toThrow("otro módulo");
  const detail = await queries.getSale(a, id);
  expect(detail!.margin).toEqual({ cost: "$120.00", amount: "$60.00", percent: "33.3 %" });
  expect((await queries.getSale(limited(), id))!.margin).toBeNull();
});

test("sin lista de precios se guarda, pero no se confirma", async () => {
  customer = await newCustomer({ priceListId: null });
  const { id } = await draft([{ source: "base" }]);
  await expect(service.confirmSale(a, id, true)).rejects.toThrow("no tiene lista de precios");
  expect(await stock()).toBe(10);
});

test("el volumen suma las líneas del mismo producto", async () => {
  await db.priceListItem.create({
    data: {
      companyId: a.companyId,
      priceListId: list,
      productId: product,
      minQuantity: 5,
      price: 70,
    },
  });
  const { id } = await draft([{ quantity: "3" }, { quantity: "2" }, { source: "base" }]);
  expect((await get(id)).lines.map((l) => Number(l.unitPrice))).toEqual([70, 70, 100]);
});

test("precio libre y descuento requieren permiso; lo autorizado se conserva", async () => {
  const seller = limited();
  const free = { source: "manual", unitPrice: "95" };
  await expect(draft([free], {}, seller)).rejects.toThrow("No tienes permiso");
  await expect(draft([{ discount: "5" }], {}, seller)).rejects.toThrow("No tienes permiso");
  const { id } = await draft([free, { discount: "5" }]);
  const lines = [free, { discount: "5" }];
  await service.saveSale(seller, id, parse(lines, { notes: "Entregar hoy" }));
  await expect(
    service.saveSale(seller, id, parse([{ ...free, quantity: "9" }, lines[1]])),
  ).rejects.toThrow("No tienes permiso");
  customer = await newCustomer();
  await expect(service.saveSale(seller, id, parse(lines))).rejects.toThrow("No tienes permiso");
  const sale = await get(id);
  expect(sale.lines.map((l) => Number(l.subtotal))).toEqual([95, 85.5]);
  expect(() => parse([{ discount: "101" }])).toThrow("100");
  expect(() => parse([{ source: "manual" }])).toThrow("Escribe el precio");
});

test("avisa si el precio cambió desde el borrador y usa el actual", async () => {
  await db.priceListItem.create({
    data: {
      companyId: a.companyId,
      priceListId: list,
      productId: product,
      minQuantity: 1,
      price: 80,
    },
  });
  const { id } = await draft([{}]);
  await adjustPriceList(a, list, "10");
  await expect(service.confirmSale(a, id)).rejects.toThrow("de $92.80 a $102.08");
  await service.confirmSale(a, id, true);
  expect(Number((await get(id)).total)).toBe(102.08);
});

test("vender bajo el costo requiere autorización", async () => {
  const { id } = await draft([{ source: "manual", unitPrice: "59.99" }]);
  await expect(service.confirmSale(limited(), id, true)).rejects.toThrow("Requiere autorización");
  await expect(service.confirmSale(a, id)).rejects.toThrow("Por debajo del costo");
  await service.confirmSale(limited("sale.belowCost"), id, true);
  const log = await db.auditLog.findFirstOrThrow({
    where: { entity: "sale", entityId: id, action: "update" },
  });
  expect(log.data).toMatchObject({ accepted: [expect.stringContaining("Por debajo del costo")] });
});

test("crédito: plazo, límite con lo que ya debe y ventas simultáneas", async () => {
  const term = await db.paymentTerm.findFirstOrThrow({
    where: { companyId: a.companyId, days: 30 },
  });
  customer = await newCustomer({ creditLimit: 250, paymentTermId: term.id });
  const first = await sell([{ quantity: "1" }]);
  expect((await get(first)).dueDate).toEqual(new Date("2027-01-28"));
  // Debe 104.40; cabe una más, pero no dos.
  const drafts = [await draft([{}]), await draft([{}])];
  const results = await Promise.allSettled(
    drafts.map((d) => service.confirmSale(limited(), d.id, true)),
  );
  expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
  const pending = drafts[results.findIndex((r) => r.status === "rejected")].id;
  await expect(service.confirmSale(a, pending)).rejects.toThrow("límite de crédito");
  await service.addPayment(a, first, payment("104.40"), false);
  await service.confirmSale(limited(), pending);
  // De contado vence el mismo día y no revisa límite.
  customer = await newCustomer();
  expect((await get(await sell([{ quantity: "5" }]))).dueDate).toEqual(new Date("2026-12-29"));
});

test("sin existencias no se vende, salvo donde se permita; los servicios no descuentan", async () => {
  const { id } = await draft([{ quantity: "11" }]);
  await expect(service.confirmSale(a, id, true)).rejects.toThrow("hay 10 pza y se necesitan 11");
  expect((await get(id)).status).toBe("DRAFT");
  await saveWarehouse(a, warehouse, {
    name: "Almacén",
    branchId: a.branchId,
    pickSteps: 1,
    usesLocations: false,
    locations: [],
    allowNegative: true,
    active: true,
  });
  await service.confirmSale(a, id, true);
  expect(await stock()).toBe(-1);
  const service_ = await newProduct({ type: "SERVICE", unit: "Servicio" });
  expect((await get(await sell([{ productId: service_ }]))).stockDocumentId).toBeNull();
});

test("lotes: se exigen al confirmar y se sugiere el que caduca antes", async () => {
  const lots = await newProduct({ tracking: "LOT" });
  await receive(lots, "5", { lotCode: "B", expiresAt: "2027-12-31" });
  await receive(lots, "5", { lotCode: "A", expiresAt: "2028-12-31" });
  const [info] = await queries.saleProducts(a, [lots]);
  expect(info.stock.map((s) => s.lotCode)).toEqual(["B", "A"]);
  const { id } = await draft([{ productId: lots }]);
  await expect(service.confirmSale(a, id, true)).rejects.toThrow("escribe el lote");
  await sell([{ productId: lots, lotCode: "B", quantity: "5" }]);
  expect(await stock(lots)).toBe(5);
});

test("cobros parciales, tope y anulación", async () => {
  const id = await sell([{}]);
  const first = await service.addPayment(a, id, payment("60"), false);
  await expect(service.addPayment(a, id, payment("60"), false)).rejects.toThrow(
    "pendiente: $44.40",
  );
  await expect(service.addPayment(a, id, payment("1"), true)).rejects.toThrow("saldo a favor");
  await service.addPayment(a, id, payment("44.40"), false);
  expect(Number((await get(id)).balance)).toBe(0);
  await expect(service.addPayment(a, id, payment("1"), false)).rejects.toThrow("ya está pagada");
  await expect(service.cancelSale(a, id, true)).rejects.toThrow("Anula primero sus cobros");
  await expect(service.cancelPayment(a, first.id)).rejects.toThrow("Se anulará");
  await service.cancelPayment(a, first.id, true);
  await expect(service.cancelPayment(a, first.id, true)).rejects.toThrow("Ya está anulado");
  expect(Number((await get(id)).balance)).toBe(60);
  const { id: other } = await draft([{}]);
  await expect(service.addPayment(a, other, payment("1"), false)).rejects.toThrow(
    "no está confirmada",
  );
});

test("dos cobros simultáneos no pasan del saldo", async () => {
  const id = await sell([{}]);
  const results = await Promise.allSettled(
    [1, 2].map(() => service.addPayment(a, id, payment("104.40"), false)),
  );
  expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
  expect(Number((await get(id)).balance)).toBe(0);
});

const collect = (amount: string, amounts: Record<string, string>, ctx = a, who = customer) =>
  service.collectPayment(
    ctx,
    who,
    collectSchema.parse({ amount, amounts, date: "2026-12-29", method: "TRANSFER", reference: "" }),
  );

test("un cobro cubre varias ventas y se anula completo", async () => {
  const [one, two, three] = [await sell([{}]), await sell([{}]), await sell([{}])];
  expect((await queries.customerDebt(a, customer))!.sales).toHaveLength(3);
  await expect(collect("200", { [one]: "104.40", [two]: "50" })).rejects.toThrow(
    "Repartiste $154.40 y el cobro es de $200.00",
  );
  await expect(collect("104.41", { [one]: "104.41" })).rejects.toThrow("pasa del saldo");
  await expect(collect("10", {})).rejects.toThrow("Repartiste");
  const paid = await collect("154.40", { [one]: "104.40", [two]: "50", [three]: "" });
  expect(Number((await get(one)).balance)).toBe(0);
  expect(Number((await get(two)).balance)).toBe(54.4);
  expect(Number((await get(three)).balance)).toBe(104.4);

  const list = async (estado = "", q = "") =>
    (await queries.listCollections(a, { q, page: 1, filters: { estado } }, new Set())).rows;
  expect(await list()).toMatchObject([{ sales: "2 ventas", amount: "$154.40" }]);
  expect(await list("", (await get(two)).folio)).toHaveLength(1);
  expect(await list("sin-complemento")).toHaveLength(0);
  expect(await queries.getSale(a, two)).toMatchObject({ payments: [{ amount: "$50.00" }] });
  expect((await queries.getCollection(a, paid.id))!.lines).toHaveLength(2);
  await expect(service.cancelSale(a, two, true)).rejects.toThrow("sus cobros");

  await expect(service.cancelPayment(a, paid.id)).rejects.toThrow("cubre 2 ventas");
  await service.cancelPayment(a, paid.id, true);
  for (const id of [one, two]) expect(Number((await get(id)).balance)).toBe(104.4);
  expect(await list("anulados")).toHaveLength(1);
});

test("un cobro no toca ventas de otro cliente ni de otra empresa", async () => {
  const id = await sell([{}]);
  const b = await newCompany();
  const other = await newCustomer();
  await expect(collect("1", { [id]: "1" }, a, other)).rejects.toThrow("no es de este cliente");
  await expect(collect("1", { [id]: "1" }, b)).rejects.toThrow("no es de este cliente");
});

test("cobros simultáneos de las mismas ventas no pasan del saldo ni se bloquean", async () => {
  const [one, two] = [await sell([{}]), await sell([{}])];
  const results = await Promise.allSettled([
    collect("208.80", { [one]: "104.40", [two]: "104.40" }),
    collect("208.80", { [two]: "104.40", [one]: "104.40" }),
  ]);
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  expect(Number((await get(one)).balance)).toBe(0);
});

test("devoluciones: regresan mercancía a su costo y suman exacto", async () => {
  // 3 × 33.33 con IVA = 115.99, que no se reparte exacto entre 3.
  const id = await sell([{ quantity: "3", source: "manual", unitPrice: "33.33" }]);
  const [line] = (await get(id)).lines;
  await receive(product, "7", { unitCost: "80" });
  const give = (quantity: string) =>
    service.addReturn(a, id, {
      warehouseId: warehouse,
      reason: "Defecto",
      quantities: { [line.id]: quantity },
    });
  await expect(give("")).rejects.toThrow("al menos un producto");
  await expect(give("0.5")).rejects.toThrow("enteras");
  const first = await give("1");
  await give("1");
  await expect(give("2")).rejects.toThrow("solo quedan 1");
  await give("1");
  const sale = await get(id);
  expect(sale.returns.map((r) => Number(r.total))).toEqual([38.66, 38.67, 38.66]);
  expect(Number(sale.balance)).toBe(0);
  expect(await stock()).toBe(17);
  // 7 × 60 + 7 × 80 y 3 devueltas a 60.
  const { cost } = await db.product.findUniqueOrThrow({ where: { id: product } });
  expect(cost.toNumber()).toBeCloseTo((10 * 60 + 7 * 80) / 17, 4);
  await expect(service.cancelSale(a, id, true)).rejects.toThrow("Anula primero sus devoluciones");
  await service.cancelReturn(a, first.id, true);
  expect(await stock()).toBe(16);
  expect(Number((await get(id)).balance)).toBe(38.66);
});

test("una venta pagada y devuelta deja saldo a favor, que se reembolsa", async () => {
  const id = await sell([{ quantity: "2" }]);
  await service.addPayment(a, id, payment("208.80"), false);
  const [line] = (await get(id)).lines;
  await service.addReturn(a, id, {
    warehouseId: warehouse,
    reason: "Cambio",
    quantities: { [line.id]: "1" },
  });
  expect(await queries.getSale(a, id)).toMatchObject({ balanceSign: -1, balance: "$104.40" });
  await expect(service.addPayment(a, id, payment("1"), false)).rejects.toThrow("ya está pagada");
  await service.addPayment(a, id, payment("104.40"), true);
  expect(Number((await get(id)).balance)).toBe(0);
});

test("se puede devolver un producto archivado", async () => {
  const id = await sell([{}]);
  await db.product.update({ where: { id: product }, data: { active: false } });
  const [line] = (await get(id)).lines;
  await service.addReturn(a, id, {
    warehouseId: warehouse,
    reason: "Garantía",
    quantities: { [line.id]: "1" },
  });
  expect(await stock()).toBe(10);
});

test("cancelar regresa la mercancía y pide el permiso que toca", async () => {
  const id = await sell([{ quantity: "4" }]);
  const seller = { ...a, permissions: ["sale.read", "sale.write"] };
  await expect(service.cancelSale(seller, id, true)).rejects.toThrow("No tienes permiso");
  await expect(service.cancelSale(a, id)).rejects.toThrow("regresará al almacén");
  await service.cancelSale(a, id, true);
  expect(await stock()).toBe(10);
  expect(Number((await get(id)).balance)).toBe(0);
  const { id: other } = await draft([{}]);
  await service.cancelSale(seller, other, true);
  await expect(service.confirmSale(a, other, true)).rejects.toThrow("ya no es un borrador");
});

test("una empresa no toca las ventas de otra", async () => {
  const b = await newCompany();
  const id = await sell([{}]);
  const theirs = await myMembershipId(b);
  await expect(draft([{}], { attendedById: theirs })).rejects.toThrow("usuario que atendió");
  await expect(service.saveSale(b, null, parse([{}]))).rejects.toThrow("cliente no existe");
  await expect(service.cancelSale(b, id, true)).rejects.toThrow("no existe");
  await expect(service.addPayment(b, id, payment("1"), false)).rejects.toThrow("no existe");
  await expect(service.confirmSale(b, id, true)).rejects.toThrow("no existe");
  expect(await queries.getSale(b, id)).toBeNull();
  expect(await queries.saleCustomer(b, customer)).toBeNull();
  expect(await queries.saleProducts(b, [product])).toEqual([]);
});

test("lista: por cobrar, vencidas y búsqueda por quien atendió", async () => {
  const id = await sell([{}], { date: "2020-01-01" });
  await draft([{}]);
  const rows = async (estado = "", q = "") =>
    (await queries.listSales(a, { q, page: 1, filters: { estado } })).rows;
  expect(await rows()).toHaveLength(2);
  expect(await rows("vencida")).toMatchObject([{ id, overdue: true, balance: "$104.40" }]);
  expect(await rows("por-cobrar", "admin")).toHaveLength(1);
  expect(await rows("borrador")).toHaveLength(1);
});

test("por cobrar: solo lo pendiente, primero lo que vence antes, con sus totales", async () => {
  const later = await sell([{}], { date: "2100-01-01" });
  const overdue = await sell([{}], { date: "2020-01-01" });
  const credit = await sell([{}]);
  const settled = await sell([{}]);
  await db.sale.update({ where: { id: credit }, data: { balance: -50 } });
  await db.sale.update({ where: { id: settled }, data: { balance: 0 } });
  await draft([{}]);
  const list = async (estado = "") =>
    (await queries.listSales(a, { q: "", page: 1, filters: { estado } }, true)).rows.map(
      (s) => s.id,
    );
  expect(await list()).toEqual([overdue, credit, later]);
  expect(await list("vencida")).toEqual([overdue]);
  expect(await list("a-favor")).toEqual([credit]);
  expect(await queries.receivableSummary(a, {})).toEqual({
    owed: "$208.80",
    overdue: "$104.40",
    credit: "$50.00",
  });
});

test("por cobrar: cada cliente con su saldo por antigüedad", async () => {
  const day = today();
  // Hoy vence hoy: aún no está vencida.
  for (const late of [0, 1, 30, 31, 60, 61, 90, 91]) {
    const id = await sell([{}]);
    await db.sale.update({
      where: { id },
      data: { dueDate: new Date(addDays(day, -late)), balance: late + 1 },
    });
  }
  const list = (estado = "", q = "") =>
    queries.listReceivables(a, { q, page: 1, filters: { estado } });
  const row = {
    id: customer,
    current: "$1.00",
    d30: "$33.00",
    d60: "$93.00",
    d90: "$153.00",
    older: "$92.00",
    credit: "",
    balance: "$372.00",
  };
  expect(await list()).toMatchObject({ rows: [row], total: 1 });
  expect((await list("vencida")).total).toBe(1);
  expect((await list("a-favor")).total).toBe(0);
  expect((await list("", "nadie")).rows).toEqual([]);
  const credit = await sell([{}]);
  await db.sale.update({ where: { id: credit }, data: { balance: -50 } });
  expect((await list("a-favor")).rows).toMatchObject([
    { ...row, credit: "$50.00", balance: "$322.00" },
  ]);
  expect(
    (await queries.listReceivables(await newCompany(), { q: "", page: 1, filters: {} })).total,
  ).toBe(0);
});

test("separa contado de crédito, en Ventas y en Por cobrar", async () => {
  const cash = await sell([{}], { date: "2026-01-10" });
  const credit = await sell([{ quantity: "2" }], { date: "2026-01-10" });
  await db.sale.update({ where: { id: credit }, data: { dueDate: new Date("2026-02-09") } });
  await draft([{}]);
  const list = async (filters: Record<string, string>, open = false) =>
    (await queries.listSales(a, { q: "", page: 1, filters }, open)).rows.map((s) => s.id);
  expect(await list({ condicion: "contado" })).toEqual([cash]);
  expect(await list({ condicion: "credito" })).toEqual([credit]);
  // Junto con otro filtro que también mira el vencimiento.
  expect(await list({ condicion: "credito", estado: "vencida" }, true)).toEqual([credit]);
  const owed = async (condicion: string) => [
    (await queries.listReceivables(a, { q: "", page: 1, filters: { condicion } })).rows[0].balance,
    (await queries.receivableSummary(a, { condicion }, customer)).owed,
  ];
  expect(await owed("contado")).toEqual(["$104.40", "$104.40"]);
  expect(await owed("credito")).toEqual(["$208.80", "$208.80"]);
  expect(await owed("")).toEqual(["$313.20", "$313.20"]);
});

test("lista: orden por total y rango de fechas", async () => {
  await draft([{ quantity: "1" }], { date: "2026-01-31" });
  await draft([{ quantity: "3" }], { date: "2026-02-01" });
  await draft([{ quantity: "2" }], { date: "2026-02-28" });
  const dates = async (more: object) =>
    (await queries.listSales(a, { q: "", page: 1, filters: {}, ...more })).rows.map((s) => s.date);
  expect(await dates({ sort: "-total" })).toEqual(["01/02/2026", "28/02/2026", "31/01/2026"]);
  expect(await dates({ sort: "total" })).toEqual(["31/01/2026", "28/02/2026", "01/02/2026"]);
  expect(await dates({ from: "2026-02-01", to: "2026-02-28" })).toEqual([
    "28/02/2026",
    "01/02/2026",
  ]);
  for (const sort of ["folio", "fecha", "cliente", "vendedor", "atendio", "saldo"])
    expect(await dates({ sort })).toHaveLength(3);
});

test("distribución: lo logístico pide dirección de entrega del cliente y guarda su copia", async () => {
  const { companyId } = a;
  const method = async (name: string, type: "PICKUP" | "LOCAL") =>
    (await saveCatalog(a, null, { kind: "envios", values: { name, type, active: true } })).id;
  const address = async (contactId: string, kind: "DELIVERY" | "FISCAL", label: string) =>
    (
      await db.contactAddress.create({
        data: { contactId, kind, label, street: "Uno 1", country: "México", position: 0 },
      })
    ).id;
  const pickup = await method("Recoge", "PICKUP");
  const local = await method("Reparto", "LOCAL");
  const home = await address(customer, "DELIVERY", "Bodega");
  const fiscal = await address(customer, "FISCAL", "Oficina");
  const foreign = await address(await newCustomer(), "DELIVERY", "Otra");
  expect(await queries.saleCustomer(a, customer)).toMatchObject({
    addresses: [{ value: home }],
    addressId: home,
  });
  const second = await address(customer, "DELIVERY", "Sucursal");
  await db.contactAddress.update({ where: { id: second }, data: { isPrimary: true } });
  expect((await queries.saleCustomer(a, customer))!.addressId).toBe("");

  for (const deliveryAddressId of [fiscal, foreign])
    await expect(draft([{}], { shippingMethodId: local, deliveryAddressId })).rejects.toThrow(
      "ya no es de entrega",
    );
  const pending = await draft([{}], { shippingMethodId: local });
  await expect(service.confirmSale(a, pending.id, true)).rejects.toThrow("Elige la dirección");

  const unset = await draft([{}], { shippingMethodId: "" });
  await expect(service.confirmSale(a, unset.id, true)).rejects.toThrow("Elige la distribución");

  // En tienda la dirección no cuenta.
  const inStore = await sell([{}], { shippingMethodId: pickup, deliveryAddressId: home });
  expect(await get(inStore)).toMatchObject({ deliveryAddressId: null, deliverTo: null });

  const id = await sell([{}], { shippingMethodId: local, deliveryAddressId: home });
  await db.contactAddress.delete({ where: { id: home } });
  expect(await queries.getSale(a, id)).toMatchObject({
    shipping: "Reparto",
    deliverTo: "Bodega, Uno 1",
  });

  const change = { name: "Reparto", type: "PICKUP" as const, active: true };
  await expect(saveCatalog(a, local, { kind: "envios", values: change })).rejects.toThrow(
    "Ya se usó en ventas",
  );
  await saveCatalog(a, local, {
    kind: "envios",
    values: { ...change, type: "LOCAL", active: false },
  });
  expect(await queries.shippingOptions(a)).toEqual([
    { value: counter, label: "Mostrador", logistic: false },
    { value: pickup, label: "Recoge", logistic: false },
  ]);
  expect(await queries.shippingOptions(a, local)).toHaveLength(3);
  await expect(draft([{}], { shippingMethodId: local })).rejects.toThrow("está archivada");
  const b = await newCompany();
  expect(b.companyId).not.toBe(companyId);
  expect(await queries.shippingOptions(b)).toEqual([]);
});
