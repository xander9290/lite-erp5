import { beforeEach, expect, test } from "vitest";
import type { Ctx } from "@/core/context";
import { today } from "@/core/dates";
import { db } from "@/core/db";
import * as admin from "@/modules/admin/service";
import { getTrip, listTrips, listVisits, searchOrders } from "@/modules/distribution/queries";
import { tripSchema, visitSchema } from "@/modules/distribution/schemas";
import * as trips from "@/modules/distribution/trips";
import { getDocument, listDocuments } from "@/modules/inventory/queries";
import { documentSchema, warehouseSchema } from "@/modules/inventory/schemas";
import * as inventory from "@/modules/inventory/service";
import { newCompany } from "./helpers";

let a: Ctx;
/** Quien solo trabaja en la sucursal que recibe. */
let north: Ctx;
let product: string;
let main: string;
let far: string;
let vehicle: string;
let driver: string;

async function post(type: "IN" | "TRANSFER", quantity: string) {
  const line = { productId: product, productLabel: "", quantity, lotCode: "", expiresAt: "" };
  const input = documentSchema.parse({
    type,
    warehouseId: main,
    toWarehouseId: type === "TRANSFER" ? far : "",
    reason: "Frágil",
    lines: [{ ...line, unitCost: "", locationId: "", toLocationId: "" }],
  });
  const { id, folio } = await inventory.saveDocument(a, null, input);
  await inventory.confirmDocument(a, id, true);
  return { id, folio };
}

beforeEach(async () => {
  a = await newCompany();
  const { companyId } = a;
  main = (await db.warehouse.findFirstOrThrow({ where: { companyId } })).id;
  const { id: branchId } = await admin.saveBranch(a, null, {
    name: "Norte",
    code: "NTE",
    address: "Av. Uno 1, Monterrey",
    state: null,
    zip: null,
    active: true,
  });
  north = { ...a, branchId, branchIds: [branchId] };
  far = (
    await inventory.saveWarehouse(
      a,
      null,
      warehouseSchema.parse({
        name: "Bodega norte",
        branchId,
        pickSteps: "1",
        usesLocations: false,
        locations: [],
        allowNegative: false,
        active: true,
      }),
    )
  ).id;
  const unit = await db.unit.findFirstOrThrow({ where: { companyId, name: "Pieza" } });
  product = (
    await db.product.create({
      data: { companyId, sku: "M", name: "Martillo", type: "GOOD", unitId: unit.id },
    })
  ).id;
  await post("IN", "50");
  driver = (await db.driver.create({ data: { companyId, name: "Beto" } })).id;
  vehicle = (await db.vehicle.create({ data: { companyId, name: "Van 1", plates: "ABC123" } })).id;
});

const save = (stops: string[], id: string | null = null) =>
  trips.saveTrip(
    a,
    id,
    tripSchema.parse({
      vehicleId: vehicle,
      driverId: driver,
      date: today(),
      notes: "",
      stops: stops.map((cargoId) => ({ cargoId, cargoLabel: "" })),
    }),
  );
const start = async (...stops: string[]) => {
  const { id } = await save(stops);
  await trips.startTrip(a, id, 0);
  return id;
};
const visit = (values = {}) =>
  visitSchema.parse({
    result: "DELIVERED",
    receivedBy: "Ana",
    reason: "",
    deliveryNotes: "",
    ...values,
  });
const failed = visit({ result: "FAILED", reason: "Cerrado" });
const receive = (id: string, quantity: string) =>
  inventory.receiveTransfer(
    north,
    id,
    { lines: [{ key: `${product}/`, quantity, locationId: "" }] },
    true,
  );
const found = async (q = "", tripId?: string) =>
  (await searchOrders(a, q, tripId)).map((o) => o.value);
const params = (filters = {}, q = "") => ({ q, page: 1, filters }) as never;
const incoming = async () => (await listDocuments(north, params({ estado: "recibir" }))).rows;
const stock = async () =>
  (
    await db.stockMove.aggregate({
      where: { productId: product, warehouseId: far },
      _sum: { quantity: true },
    })
  )._sum.quantity?.toNumber() ?? 0;

test("un viaje entrega el traspaso, y la mercancía entra cuando la sucursal la recibe", async () => {
  const { id, folio } = await post("TRANSFER", "10");
  expect(await found("norte")).toEqual([id]);
  expect(await found("otra")).toEqual([]);
  const trip = await start(id);
  expect((await getTrip(a, trip))!.stops[0]).toMatchObject({
    isTransfer: true,
    folio,
    customer: "Bodega norte · Norte",
    deliverTo: "Av. Uno 1, Monterrey",
    owed: "",
    goods: [{ name: "Martillo", quantity: "10 pza" }],
  });
  expect(await getDocument(a, id)).toMatchObject({
    trip: { onRoute: true, carrier: "Beto · Van 1 · ABC123" },
  });
  await expect(inventory.cancelDocument(a, id, true)).rejects.toThrow("Va en ruta");
  await expect(trips.finishTrip(a, trip, 10)).rejects.toThrow(folio);
  expect((await incoming())[0].arrived).toBe("");

  await trips.registerVisit(a, trip, id, visit({ deliveryNotes: "Una caja golpeada" }));
  await expect(trips.registerVisit(a, trip, id, visit())).rejects.toThrow("ya está registrada");
  expect(await stock()).toBe(0);
  expect((await incoming())[0].arrived).toBeTruthy();
  expect((await getTrip(a, trip))!.stops[0].detail).toBe("Ana · Una caja golpeada");
  // Ya entregado no sube a otro viaje hasta que la sucursal lo cuente.
  expect(await found()).toEqual([]);
  await expect(save([id])).rejects.toThrow("falta que la sucursal lo reciba");
  await expect(inventory.cancelDocument(a, id)).rejects.toThrow("ya lo entregó a Ana");

  await trips.undoVisit(a, trip, id, true);
  await trips.registerVisit(a, trip, id, visit());
  await receive(id, "10");
  expect(await stock()).toBe(10);
  expect(await incoming()).toEqual([]);
  await expect(trips.undoVisit(a, trip, id, true)).rejects.toThrow("no se deshace");
  await trips.finishTrip(a, trip, 10);
  // La hoja de ruta sigue diciendo lo que llevó.
  expect((await getTrip(a, trip))!.stops[0].goods).toMatchObject([{ quantity: "10 pza" }]);
  expect((await listVisits(a, params({}, "norte"))).rows).toMatchObject([
    { order: folio, customer: "Bodega norte · Norte", delivered: true },
  ]);
  expect((await listTrips(a, params({}, folio))).total).toBe(1);
});

test("lo no entregado y lo que faltó pueden ir en otro viaje", async () => {
  const { id } = await post("TRANSFER", "10");
  const first = await start(id);
  await trips.registerVisit(a, first, id, failed);
  expect(await found()).toEqual([id]);
  await trips.finishTrip(a, first, 0);

  const second = await start(id);
  await trips.registerVisit(a, second, id, visit());
  await receive(id, "7");
  await trips.finishTrip(a, second, 0);
  expect(await found()).toEqual([id]);

  const third = await start(id);
  expect((await getTrip(a, third))!.stops[0].goods).toMatchObject([{ quantity: "3 pza" }]);
  // La sucursal lo recibió antes de que el chofer registrara qué pasó.
  await receive(id, "3");
  await expect(trips.registerVisit(a, third, id, failed)).rejects.toThrow("ya lo recibió");
  await trips.registerVisit(a, third, id, visit());
  expect(await stock()).toBe(10);
  expect((await getTrip(a, second))!.stops[0].goods).toMatchObject([{ quantity: "10 pza" }]);
});

test("solo suben traspasos en tránsito que no estén en otro viaje", async () => {
  const one = await post("TRANSFER", "1");
  const two = await post("TRANSFER", "2");
  const { id } = await save([one.id]);
  await expect(save([two.id, one.id])).rejects.toThrow(`${one.folio} ya está en el viaje`);
  expect(await found()).toEqual([two.id]);
  expect(await found("", id)).toEqual([one.id, two.id]);
  await expect(save(["x"])).rejects.toThrow("no existe");
  const other = await newCompany();
  expect(await searchOrders(other, "")).toEqual([]);

  // Cancelado antes de salir, el viaje pide quitarlo.
  await inventory.cancelDocument(a, one.id, true);
  await expect(trips.startTrip(a, id, 0)).rejects.toThrow("no está en tránsito");
  await save([two.id], id);
  await trips.startTrip(a, id, 0);
  await trips.undoStart(a, id, true);
  await trips.cancelTrip(a, id, true);
  expect(await found()).toEqual([two.id]);
});

test("si el envío se cancela, lo que pasó en el viaje ya no se deshace", async () => {
  const { id } = await post("TRANSFER", "4");
  const trip = await start(id);
  await trips.registerVisit(a, trip, id, failed);
  await inventory.cancelDocument(a, id, true);
  await expect(trips.undoVisit(a, trip, id, true)).rejects.toThrow("ya no está en tránsito");
});

test("el chofer entrega sin permisos de inventario y cada parada lleva una sola cosa", async () => {
  const { id } = await post("TRANSFER", "4");
  const { companyId, userId } = a;
  const membership = await db.membership.findFirstOrThrow({ where: { companyId, userId } });
  await db.driver.update({ where: { id: driver }, data: { membershipId: membership.id } });
  const me = { ...a, permissions: ["delivery.drive"] };
  const trip = (await save([id])).id;
  await trips.startTrip(me, trip, 0);
  expect((await getTrip(me, trip, true))!.stops[0]).toMatchObject({ href: false });
  await trips.registerVisit(me, trip, id, visit());
  await trips.finishTrip(me, trip, 5);
  await expect(
    db.tripStop.create({ data: { companyId, tripId: trip, position: 9 } }),
  ).rejects.toThrow();
});
