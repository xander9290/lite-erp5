import { beforeEach, expect, test } from "vitest";
import type { Ctx } from "@/core/context";
import { db } from "@/core/db";
import { getOrder, listOrders } from "@/modules/distribution/queries";
import { deliverySchema } from "@/modules/distribution/schemas";
import * as service from "@/modules/distribution/service";
import { myMembershipId } from "@/modules/admin/queries";
import { availableStock, getProductStock, listStock } from "@/modules/inventory/queries";
import { documentSchema } from "@/modules/inventory/schemas";
import * as inventory from "@/modules/inventory/service";
import { returnSchema, saleSchema } from "@/modules/sales/schemas";
import * as sales from "@/modules/sales/service";
import { newCompany } from "./helpers";

let a: Ctx;
let warehouse: string;
let customer: string;
let product: string;
let service_: string;
let counter: string;
let pickup: string;
/** Etapas del almacén en ventas que no son de mostrador. */
let steps: number;

beforeEach(async () => {
  a = await newCompany();
  steps = 3;
  const { companyId } = a;
  warehouse = (await db.warehouse.findFirstOrThrow({ where: { companyId } })).id;
  const method = async (name: string, type: "IN_STORE" | "PICKUP") =>
    (await db.shippingMethod.create({ data: { companyId, name, type } })).id;
  counter = await method("Mostrador", "IN_STORE");
  pickup = await method("Recoge", "PICKUP");
  const list = await db.priceList.create({ data: { companyId, name: "Lista" } });
  customer = (
    await db.contact.create({
      data: { companyId, name: "Cliente", isCustomer: true, priceListId: list.id },
    })
  ).id;
  const unit = await db.unit.findFirstOrThrow({ where: { companyId, name: "Pieza" } });
  const create = async (sku: string, type: "GOOD" | "SERVICE") =>
    (
      await db.product.create({
        data: { companyId, sku, name: `Prod ${sku}`, type, unitId: unit.id, price: 100 },
      })
    ).id;
  product = await create("P1", "GOOD");
  service_ = await create("S1", "SERVICE");
  await stockDocument("IN", "10");
});

async function stockDocument(
  type: "IN" | "OUT" | "ADJUST",
  quantity: string,
  confirmed = true,
  unitCost = "",
  productId = product,
  lotCode = "",
) {
  const { id } = await inventory.saveDocument(
    a,
    null,
    documentSchema.parse({
      type,
      warehouseId: warehouse,
      toWarehouseId: "",
      reason: "Prueba",
      lines: [
        {
          productId,
          productLabel: "",
          quantity,
          lotCode,
          expiresAt: "",
          unitCost,
          locationId: "",
          toLocationId: "",
        },
      ],
    }),
  );
  await inventory.confirmDocument(a, id, confirmed);
}

async function sell(quantity = "4", shippingMethodId = pickup, productId = product, lotCode = "") {
  const pickSteps = shippingMethodId === counter ? 1 : steps;
  await db.warehouse.update({ where: { id: warehouse }, data: { pickSteps } });
  const me = await myMembershipId(a);
  const { id } = await sales.saveSale(
    a,
    null,
    saleSchema.parse({
      customerId: customer,
      customerLabel: "",
      warehouseId: warehouse,
      salespersonId: me,
      attendedById: me,
      date: "2026-12-31",
      cfdiUse: "",
      shippingMethodId,
      deliveryAddressId: "",
      notes: "",
      lines: [
        {
          productId,
          productLabel: "",
          quantity,
          source: "base",
          unitPrice: "",
          discount: "",
          lotCode,
        },
      ],
    }),
  );
  await sales.confirmSale(a, id, true);
  return id;
}

const giveBack = async (saleId: string, quantity: string, locationId = "") => {
  const line = await db.saleLine.findFirstOrThrow({ where: { saleId } });
  return sales.addReturn(
    a,
    saleId,
    returnSchema.parse({
      warehouseId: warehouse,
      locationId,
      reason: "No lo quiso",
      quantities: { [line.id]: quantity },
    }),
  );
};

const delivery = deliverySchema.parse({ receivedBy: "Ana", deliveryNotes: "" });
const list = async (filters = {}, ctx = a) =>
  (await listOrders(ctx, { q: "", page: 1, filters } as never)).rows.map((o) => o.id);
const stockRow = async () => {
  const { rows } = await listStock(a, { q: "", page: 1, filters: {} } as never);
  return rows.find((r) => r.productId === product)!;
};

test("un pedido se surte, se entrega y guarda quién y cuándo", async () => {
  const id = await sell();
  expect((await getOrder(a, id))!.stage).toBe("TO_PICK");
  await expect(service.deliverOrder(a, id, delivery)).rejects.toThrow("cambió de etapa");
  await service.pickOrder(a, id);
  await expect(service.pickOrder(a, id)).rejects.toThrow("cambió de etapa");
  await service.deliverOrder(a, id, delivery);
  const order = (await getOrder(a, id))!;
  expect(order).toMatchObject({ stage: "DELIVERED", receivedBy: "Ana", deliveryNotes: null });
  expect(order.picked).toContain("Admin");
  expect(order.delivered).toContain("Admin");
});

test("mostrador y servicios quedan entregados al confirmar y se cancelan como siempre", async () => {
  for (const id of [await sell("1", counter), await sell("1", pickup, service_)]) {
    const order = (await getOrder(a, id))!;
    expect(order).toMatchObject({ stage: "DELIVERED", needsPicking: false });
    await expect(service.undoDelivery(a, id, true)).rejects.toThrow("cambió de etapa");
    await sales.cancelSale(a, id, true);
    expect(await getOrder(a, id)).toBeNull();
  }
});

test("surtida o entregada no se cancela; deshacer regresa una etapa", async () => {
  const id = await sell();
  await service.pickOrder(a, id);
  await expect(sales.cancelSale(a, id, true)).rejects.toThrow("Deshaz primero el surtido");
  await service.deliverOrder(a, id, delivery);
  await expect(sales.cancelSale(a, id, true)).rejects.toThrow("Registra una devolución");
  await expect(service.undoDelivery(a, id)).rejects.toThrow("sin entregar");
  await service.undoDelivery(a, id, true);
  expect(await getOrder(a, id)).toMatchObject({
    stage: "PICKED",
    receivedBy: null,
    delivered: null,
  });
  await service.undoPick(a, id, true);
  await sales.cancelSale(a, id, true);
  expect((await stockRow()).quantity).toBe("10 pza");
});

test("confirmar aparta; surtir da salida y deshacerlo la regresa", async () => {
  const id = await sell("4");
  expect(await stockRow()).toMatchObject({
    quantity: "10 pza",
    reserved: "4 pza",
    available: "6 pza",
  });
  // Lo apartado no se vende, ni en mostrador, ni sale por otro lado.
  await expect(sell("7")).rejects.toThrow("hay 10 pza, con 4 para otras ventas, y se necesitan 7");
  await expect(sell("7", counter)).rejects.toThrow("para otras ventas");
  await expect(stockDocument("OUT", "7")).rejects.toThrow("para otras ventas");
  expect((await availableStock(a, [product]))[0].quantity).toBe("6");

  await service.pickOrder(a, id);
  expect(await stockRow()).toMatchObject({ quantity: "6 pza", reserved: "", available: "6 pza" });
  const { stockDocumentId } = await db.sale.findUniqueOrThrow({ where: { id } });
  await service.undoPick(a, id, true);
  expect(await stockRow()).toMatchObject({ quantity: "10 pza", reserved: "4 pza" });
  expect(
    await db.stockDocument.findUniqueOrThrow({ where: { id: stockDocumentId! } }),
  ).toMatchObject({ status: "CANCELLED" });
  await sales.cancelSale(a, id, true);
  expect(await stockRow()).toMatchObject({ quantity: "10 pza", reserved: "" });
});

test("devolver antes de surtir solo libera; después regresa la mercancía", async () => {
  const id = await sell("4");
  const early = await giveBack(id, "1");
  expect(early.stockDocumentId).toBeNull();
  expect(await stockRow()).toMatchObject({ quantity: "10 pza", reserved: "3 pza" });
  expect((await getOrder(a, id))!.lines[0].quantity).toBe("3 pza");
  await sales.cancelReturn(a, early.id, true);
  expect((await getProductStock(a, product))!.warehouses[0].reserved).toBe("4 pza");

  const again = await giveBack(id, "1");
  await service.pickOrder(a, id);
  expect((await stockRow()).quantity).toBe("7 pza");
  await expect(sales.cancelReturn(a, again.id, true)).rejects.toThrow("Deshaz primero el surtido");
  const late = await giveBack(id, "1");
  expect((await stockRow()).quantity).toBe("8 pza");
  await expect(service.undoPick(a, id, true)).rejects.toThrow("Anúlala primero");
  await sales.cancelReturn(a, late.id, true);
  await service.undoPick(a, id, true);
  expect(await stockRow()).toMatchObject({ quantity: "10 pza", reserved: "3 pza" });
  await giveBack(id, "3");
  await expect(service.pickOrder(a, id)).rejects.toThrow("nada que surtir");
});

test("anular una devolución sin surtir pide que todavía alcance", async () => {
  const id = await sell("10");
  const back = await giveBack(id, "5");
  await sell("5", counter);
  await expect(sales.cancelReturn(a, back.id, true)).rejects.toThrow("para otras ventas");
});

test("un conteo puede bajar de lo apartado, con aviso, y se surte lo que alcance", async () => {
  const [first, second] = [await sell("4"), await sell("4")];
  await expect(stockDocument("ADJUST", "5", false)).rejects.toThrow(
    "No alcanzará para lo apartado",
  );
  await stockDocument("ADJUST", "5");
  expect(await stockRow()).toMatchObject({ available: "-3 pza", alert: true });
  await service.pickOrder(a, first);
  await expect(service.pickOrder(a, second)).rejects.toThrow("hay 1 pza y se necesitan 4");
  expect((await getOrder(a, second))!.stage).toBe("TO_PICK");
});

test("dos ventas simultáneas no apartan la misma mercancía", async () => {
  const results = await Promise.allSettled([sell("6"), sell("6")]);
  expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
  expect((await stockRow()).reserved).toBe("6 pza");
});

test("el costo de la venta es el de cuando se surtió", async () => {
  await stockDocument("IN", "10", true, "60");
  const id = await sell("2");
  const cost = async () =>
    (await db.saleLine.findFirstOrThrow({ where: { saleId: id } })).unitCost.toNumber();
  expect(await cost()).toBe(30);
  await stockDocument("IN", "20", true, "50");
  await service.pickOrder(a, id);
  expect(await cost()).toBe(40);
});

test("lotes: se aparta el elegido", async () => {
  const lot = await db.product.create({
    data: {
      companyId: a.companyId,
      sku: "L1",
      name: "Con lote",
      type: "GOOD",
      tracking: "LOT",
      price: 100,
      unitId: (await db.product.findUniqueOrThrow({ where: { id: product } })).unitId,
    },
  });
  for (const code of ["A", "B"]) await stockDocument("IN", "3", true, "", lot.id, code);
  await sell("2", pickup, lot.id, "A");
  await expect(sell("2", pickup, lot.id, "A")).rejects.toThrow("de ese lote o serie, con 2");
  await sell("3", pickup, lot.id, "B");
  expect((await availableStock(a, [lot.id])).map((s) => [s.lotCode, s.quantity])).toEqual([
    ["A", "1"],
  ]);
});

test("dos etapas: surtir y entregar es un solo paso", async () => {
  steps = 1; // Lo que se recoge después nunca se da por entregado al confirmar.
  const id = await sell("4");
  expect(await getOrder(a, id)).toMatchObject({ stage: "TO_PICK", pickSteps: 2 });
  await expect(service.pickOrder(a, id)).rejects.toThrow("un solo paso");
  await expect(service.checkOrder(a, id)).rejects.toThrow("no lleva revisión");
  await service.deliverOrder(a, id, delivery);
  const order = (await getOrder(a, id))!;
  expect(order).toMatchObject({ stage: "DELIVERED", receivedBy: "Ana", needsPicking: true });
  expect(order.picked).toBeTruthy();
  expect(await stockRow()).toMatchObject({ quantity: "6 pza", reserved: "" });
  await expect(sales.cancelSale(a, id, true)).rejects.toThrow("Registra una devolución");

  await expect(service.undoDelivery(a, id)).rejects.toThrow("regresará al almacén");
  await service.undoDelivery(a, id, true);
  expect(await getOrder(a, id)).toMatchObject({
    stage: "TO_PICK",
    receivedBy: null,
    picked: null,
    delivered: null,
  });
  expect(await stockRow()).toMatchObject({ quantity: "10 pza", reserved: "4 pza" });
});

test("cuatro etapas: no se entrega sin revisar", async () => {
  steps = 4;
  const id = await sell();
  // Cambiar el almacén no afecta a lo ya confirmado.
  await db.warehouse.update({ where: { id: warehouse }, data: { pickSteps: 1 } });
  await service.pickOrder(a, id);
  await expect(service.deliverOrder(a, id, delivery)).rejects.toThrow("cambió de etapa");
  await service.checkOrder(a, id);
  expect(await list({ etapa: "revisados" })).toEqual([id]);
  expect(await list()).toEqual([id]);
  await expect(sales.cancelSale(a, id, true)).rejects.toThrow("Deshaz primero el surtido");
  await expect(service.undoPick(a, id, true)).rejects.toThrow("cambió de etapa");
  await service.deliverOrder(a, id, delivery);
  expect((await getOrder(a, id))!.checked).toContain("Admin");
  await expect(service.undoDelivery(a, id)).rejects.toThrow("quedar revisado");
  await service.undoDelivery(a, id, true);
  await service.undoCheck(a, id, true);
  expect(await getOrder(a, id)).toMatchObject({ stage: "PICKED", checked: null });
});

test("mostrador sigue las etapas del almacén", async () => {
  steps = 2;
  const aqui = await db.shippingMethod.create({
    data: { companyId: a.companyId, name: "Aquí", type: "IN_STORE" },
  });
  const id = await sell("1", aqui.id);
  expect(await getOrder(a, id)).toMatchObject({ stage: "TO_PICK", pickSteps: 2 });
  // Sin mercancía no hay nada que surtir.
  expect((await getOrder(a, await sell("1", aqui.id, service_)))!.stage).toBe("DELIVERED");
});

/** Enciende las ubicaciones, con piezas del producto en cada una; lo demás queda sin ubicación. */
async function locate(stock: Record<string, number>) {
  const ids: Record<string, string> = {};
  await db.warehouse.update({ where: { id: warehouse }, data: { usesLocations: true } });
  for (const [code, quantity] of Object.entries(stock)) {
    const data = { companyId: a.companyId, warehouseId: warehouse, code };
    ids[code] = (await db.location.create({ data })).id;
    if (quantity)
      await inventory.relocate(a, {
        productId: product,
        warehouseId: warehouse,
        locationId: "",
        toLocationId: ids[code],
        lotCode: "",
        quantity: String(quantity),
      });
  }
  return ids;
}

/** Ubicación y cantidad de cada renglón del pedido. */
const route = async (id: string) =>
  (await getOrder(a, id))!.lines.map((l) => [l.location, l.quantity]);

test("la hoja de surtido dice cuánto tomar de cada ubicación, en su orden", async () => {
  const id = await sell();
  expect(await getOrder(a, id)).toMatchObject({ usesLocations: false });
  expect(await route(id)).toEqual([["", "4 pza"]]);
  await locate({ "A-10": 1, "A-2": 2 });
  const planned = [
    ["A-2", "2 pza"],
    ["A-10", "1 pza"],
    ["", "1 pza"],
  ];
  expect(await route(id)).toEqual(planned);
  await service.pickOrder(a, id);
  // Ya surtido, de dónde se tomó; no lo que queda.
  expect(await route(id)).toEqual(planned);
});

test("el surtidor corrige de dónde tomó, y debe sumar lo que se surte", async () => {
  const id = await sell();
  const ids = await locate({ "A-1": 2, "B-1": 3 });
  const [{ id: saleLineId }] = (await getOrder(a, id))!.lines;
  const from = (code: string, quantity: string) => ({
    saleLineId,
    locationId: ids[code] ?? "",
    quantity,
  });
  const pick = (...places: Parameters<typeof service.pickOrder>[2] & object) =>
    service.pickOrder(a, id, places);
  await expect(pick(from("B-1", "3"))).rejects.toThrow("anotaste 3 pza y se surten 4");
  await expect(pick(from("B-1", "4"))).rejects.toThrow("en B-1 hay 3 pza");
  await expect(pick({ ...from("B-1", "4"), saleLineId: "x" })).rejects.toThrow("no es de este");
  // Vacía es "sin ubicación", no lo que decida el sistema.
  await pick(from("B-1", "3"), from("", "1"));
  expect(await route(id)).toEqual([
    ["B-1", "3 pza"],
    ["", "1 pza"],
  ]);
  const places = [from("A-1", "2"), from("B-1", "2")];
  await expect(service.deliverOrder(a, id, delivery, places)).rejects.toThrow("antes de entregar");
  await service.undoPick(a, id, true);
  expect(await route(id)).toEqual([
    ["A-1", "2 pza"],
    ["B-1", "2 pza"],
  ]);
});

test("en dos etapas se corrige la ubicación al entregar", async () => {
  const id = await sell();
  await db.sale.update({ where: { id }, data: { pickSteps: 2 } });
  const ids = await locate({ "A-1": 4, "B-1": 4 });
  const [{ id: saleLineId }] = (await getOrder(a, id))!.lines;
  const places = [{ saleLineId, locationId: ids["B-1"], quantity: "4" }];
  await service.deliverOrder(a, id, delivery, places);
  expect(await getOrder(a, id)).toMatchObject({ stage: "DELIVERED", receivedBy: "Ana" });
  expect(await route(id)).toEqual([["B-1", "4 pza"]]);
});

test("una devolución entra a la ubicación elegida o a la habitual", async () => {
  const id = await sell();
  const ids = await locate({ "A-1": 0, DEV: 0 });
  await service.pickOrder(a, id);
  await inventory.saveMinimums(a, product, {
    minimums: {},
    locations: { [warehouse]: ids["A-1"] },
  });
  await giveBack(id, "1", ids.DEV);
  await giveBack(id, "2");
  const moves = await db.stockMove.findMany({
    where: { productId: product, NOT: { locationId: null } },
    include: { location: true },
    orderBy: { id: "asc" },
  });
  expect(moves.map((m) => [m.location!.code, m.quantity.toNumber()])).toEqual([
    ["DEV", 1],
    ["A-1", 2],
  ]);
});

test("lista: pendientes del más antiguo al más nuevo, sin lo devuelto ni otra empresa", async () => {
  const [first, second, third] = [await sell("1"), await sell("1"), await sell("1")];
  const inStore = await sell("1", counter);
  await service.pickOrder(a, second);
  await giveBack(third, "1");
  expect(await list()).toEqual([first, second]);
  expect(await list({ etapa: "surtidos" })).toEqual([second]);
  expect(await list({ etapa: "entregados" })).toEqual([inStore]);
  expect(await list({ etapa: "todos", envio: pickup })).toEqual([third, second, first]);

  const other = await newCompany();
  expect(await list({ etapa: "todos" }, other)).toEqual([]);
  expect(await getOrder(other, first)).toBeNull();
  await expect(service.pickOrder(other, first)).rejects.toThrow("cambió de etapa");
});
