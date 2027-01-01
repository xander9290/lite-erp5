import { createHash, randomUUID } from "node:crypto";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { hasStorage, sign } from "@/core/cloudinary";
import type { Ctx } from "@/core/context";
import { addDays, today } from "@/core/dates";
import { db } from "@/core/db";
import {
  getOrder,
  getTrip,
  listMyTrips,
  listOrders,
  listTrips,
  listVisits,
  readEvidence,
  searchOrders,
} from "@/modules/distribution/queries";
import { tripSchema, visitSchema } from "@/modules/distribution/schemas";
import * as service from "@/modules/distribution/service";
import * as trips from "@/modules/distribution/trips";
import {
  getWaybill,
  lacksWaybill,
  stampTrip,
  tripWaybill,
  tripWaybills,
} from "@/modules/distribution/waybill";
import { getSaleInvoice, listSaleInvoices } from "@/modules/invoicing/sale-queries";
import { cancelSaleInvoice } from "@/modules/invoicing/stamping";
import * as sales from "@/modules/sales/service";
import { newCompany } from "./helpers";

let a: Ctx;
let orders: string[];
let vehicle: string;
let driver: string;
let local: string;

/** Pedidos ya surtidos, sin pasar por la venta completa. */
async function pickedOrder(folio: string, shippingMethodId = local) {
  const { companyId } = a;
  const customer = await db.contact.findFirstOrThrow({ where: { companyId, name: "Cliente" } });
  const member = await db.membership.findFirstOrThrow({ where: { companyId } });
  const warehouse = await db.warehouse.findFirstOrThrow({ where: { companyId } });
  const sale = await db.sale.create({
    data: {
      companyId,
      folio,
      status: "CONFIRMED",
      stage: "PICKED",
      pickSteps: 3,
      pickedAt: new Date(),
      confirmedAt: new Date(),
      customerId: customer.id,
      customerName: "Cliente",
      salespersonId: member.id,
      attendedById: member.id,
      warehouseId: warehouse.id,
      date: new Date(today()),
      dueDate: new Date(addDays(today(), 30)),
      shippingMethodId,
      deliverTo: { label: "Bodega", street: "Uno 1", country: "México" },
      subtotal: 100,
      total: 100,
      balance: 100,
    },
  });
  return sale.id;
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

beforeEach(async () => {
  a = await newCompany();
  const { companyId } = a;
  await db.contact.create({
    data: { companyId, name: "Cliente", isCustomer: true, phone: "+523312345678" },
  });
  local = (await db.shippingMethod.create({ data: { companyId, name: "Local", type: "LOCAL" } }))
    .id;
  driver = (await db.driver.create({ data: { companyId, name: "Beto" } })).id;
  vehicle = (
    await db.vehicle.create({
      data: { companyId, name: "Van 1", plates: "ABC123", odometer: 1000 },
    })
  ).id;
  orders = [await pickedOrder("V-1"), await pickedOrder("V-2")];
});

const save = (stops = orders, id: string | null = null, other = {}) =>
  trips.saveTrip(
    a,
    id,
    tripSchema.parse({
      vehicleId: vehicle,
      driverId: driver,
      date: today(),
      notes: "",
      stops: stops.map((cargoId) => ({ cargoId, cargoLabel: "" })),
      ...other,
    }),
  );
const visit = (values: object) =>
  visitSchema.parse({
    result: "DELIVERED",
    receivedBy: "Ana",
    reason: "",
    deliveryNotes: "",
    ...values,
  });
const stage = async (id: string) => (await getOrder(a, id))!.stage;
const params = (filters = {}) => ({ q: "", page: 1, filters }) as never;

test("un viaje sale, registra sus entregas y regresa", async () => {
  const { id, folio } = await save([orders[1], orders[0]]);
  expect(folio).toMatch(/\bVIA\/00001$/);
  expect((await getTrip(a, id))!.stops.map((s) => s.folio)).toEqual(["V-2", "V-1"]);
  await trips.startTrip(a, id, 1010);
  expect(await stage(orders[0])).toBe("ON_ROUTE");
  await expect(sales.cancelSale(a, orders[0], true)).rejects.toThrow("va en ruta");
  await expect(save(orders, id)).rejects.toThrow("ya no es un borrador");
  expect((await listOrders(a, params())).total).toBe(2);
  expect((await listOrders(a, params({ etapa: "en-ruta" }))).total).toBe(2);

  await trips.registerVisit(a, id, orders[0], visit({}));
  await expect(trips.finishTrip(a, id, 1050)).rejects.toThrow("V-2");
  await trips.registerVisit(a, id, orders[1], visit({ result: "FAILED", reason: "Cerrado" }));
  await expect(trips.finishTrip(a, id, 1009)).rejects.toThrow("no puede ser menor");
  await trips.finishTrip(a, id, 1050);

  expect(await getOrder(a, orders[0])).toMatchObject({ stage: "DELIVERED", receivedBy: "Ana" });
  const failed = (await getOrder(a, orders[1]))!;
  expect(failed.stage).toBe("PICKED");
  expect(failed.trips[0].failed![0]).toBe("Cerrado");
  expect((await db.vehicle.findUniqueOrThrow({ where: { id: vehicle } })).odometer).toBe(1050);
  expect(await getTrip(a, id)).toMatchObject({ status: "DONE", distance: "40 km" });

  // Lo no entregado puede ir en otro viaje, y la bitácora guarda los dos.
  const second = await save([orders[1]]);
  await trips.startTrip(a, second.id, 1050);
  await trips.registerVisit(a, second.id, orders[1], visit({}));
  await trips.finishTrip(a, second.id, 1050);
  const log = (await listVisits(a, params({ chofer: driver }))).rows;
  expect(log.map((v) => [v.order, v.delivered])).toEqual([
    ["V-2", true],
    ["V-1", true],
    ["V-2", false],
  ]);
  const [last] = (await listTrips(a, params({ estado: "terminado" }))).rows;
  expect(last).toMatchObject({ delivered: "1 de 1", last: last.last });
  expect(last.last).toBeTruthy();
});

test("solo lleva pedidos surtidos, por enviar y que no estén en otro viaje", async () => {
  const { companyId } = a;
  const pickup = await db.shippingMethod.create({
    data: { companyId, name: "Recoge", type: "PICKUP" },
  });
  const collected = await pickedOrder("V-3", pickup.id);
  await expect(save([collected])).rejects.toThrow("lo recoge");
  const { id } = await save([orders[0]]);
  await expect(save(orders)).rejects.toThrow("V-1 ya está en el viaje");
  const found = async (tripId?: string) => (await searchOrders(a, "", tripId)).map((o) => o.value);
  expect(await found()).toEqual([orders[1]]);
  expect(await found(id)).toEqual(orders);
  expect(() =>
    tripSchema.parse({
      vehicleId: "v",
      driverId: "d",
      date: today(),
      notes: "",
      stops: [orders[0], orders[0]].map((cargoId) => ({ cargoId, cargoLabel: "" })),
    }),
  ).toThrow("Ya está en otra línea");

  // Si cambió desde que se armó, no sale.
  await service.undoPick(a, orders[0], true);
  await expect(trips.startTrip(a, id, 1000)).rejects.toThrow("Ya no están por entregarse: V-1");
  await trips.cancelTrip(a, id, true);
  await expect(trips.startTrip(a, id, 1000)).rejects.toThrow("ya no es un borrador");
  await db.sale.update({
    where: { id: orders[0] },
    data: { stage: "PICKED", pickedAt: new Date() },
  });
  await save(orders);
});

test("un pedido con revisión sale revisado y así regresa si no se entrega", async () => {
  const id = orders[0];
  await db.sale.update({ where: { id }, data: { pickSteps: 4 } });
  await expect(save([id])).rejects.toThrow("no está revisado");
  expect((await searchOrders(a, "")).map((o) => o.value)).toEqual([orders[1]]);
  await service.checkOrder(a, id);
  expect((await searchOrders(a, "")).map((o) => o.value)).toEqual(orders);
  const trip = await save([id]);
  await trips.startTrip(a, trip.id, 1000);
  await trips.undoStart(a, trip.id, true);
  expect(await stage(id)).toBe("CHECKED");
  await trips.startTrip(a, trip.id, 1000);
  await trips.registerVisit(a, trip.id, id, visit({ result: "FAILED", reason: "Cerrado" }));
  expect(await stage(id)).toBe("CHECKED");
  await trips.undoVisit(a, trip.id, id, true);
  expect(await stage(id)).toBe("ON_ROUTE");
});

test("un vehículo o un chofer no va en dos viajes a la vez", async () => {
  const { companyId } = a;
  const van = await db.vehicle.create({ data: { companyId, name: "Van 2", plates: "XYZ987" } });
  const beto = await db.driver.create({ data: { companyId, name: "Caro" } });
  const first = await save([orders[0]]);
  const second = await save([orders[1]], null, { driverId: beto.id });
  await Promise.allSettled([
    trips.startTrip(a, first.id, 1000),
    trips.startTrip(a, second.id, 1000),
  ]);
  expect(await db.trip.count({ where: { companyId, status: "ON_ROUTE" } })).toBe(1);
  const [running, waiting] = (await stage(orders[0])) === "ON_ROUTE" ? [0, 1] : [1, 0];
  const ids = [first.id, second.id];
  await expect(trips.startTrip(a, ids[waiting], 1000)).rejects.toThrow("Van 1 sigue en ruta");
  const sameDriver = running ? beto.id : driver;
  await save([orders[waiting]], ids[waiting], { vehicleId: van.id, driverId: sameDriver });
  await expect(trips.startTrip(a, ids[waiting], 1000)).rejects.toThrow("sigue en ruta");
});

test("licencia o póliza vencida y kilometraje menor avisan y queda quién lo aceptó", async () => {
  const expired = new Date(addDays(today(), -1));
  await db.driver.update({ where: { id: driver }, data: { licenseExpiresAt: expired } });
  await db.vehicle.update({ where: { id: vehicle }, data: { policyExpiresAt: expired } });
  const { id } = await save();
  await expect(trips.startTrip(a, id, 900)).rejects.toThrow(
    /licencia de Beto venció.*póliza de Van 1 venció.*1,000 km/,
  );
  await trips.startTrip(a, id, 900, true);
  const log = await db.auditLog.findFirstOrThrow({
    where: { entityId: id },
    orderBy: { createdAt: "desc" },
  });
  expect((log.data as { accepted: string[] }).accepted).toHaveLength(3);
});

test("se corrigen la salida, una entrega en ruta y una de un viaje terminado", async () => {
  const { id } = await save();
  await trips.startTrip(a, id, 1000);
  await trips.undoStart(a, id, true);
  expect(await stage(orders[0])).toBe("PICKED");
  await trips.startTrip(a, id, 1000);

  for (const values of [{}, { result: "FAILED", reason: "Cerrado" }]) {
    await trips.registerVisit(a, id, orders[0], visit(values));
    await expect(trips.undoStart(a, id, true)).rejects.toThrow("ya tiene entregas");
    if (!("result" in values))
      await expect(service.undoDelivery(a, orders[0], true)).rejects.toThrow("sigue en ruta");
    await trips.undoVisit(a, id, orders[0], true);
    expect(await getOrder(a, orders[0])).toMatchObject({ stage: "ON_ROUTE", receivedBy: null });
  }

  for (const order of orders) await trips.registerVisit(a, id, order, visit({}));
  await trips.finishTrip(a, id, 1000);
  await expect(trips.undoVisit(a, id, orders[0], true)).rejects.toThrow("no está en ruta");
  await service.undoDelivery(a, orders[0], true);
  expect((await getTrip(a, id))!.stops[0]).toMatchObject({ delivered: false });
  await save([orders[0]]);
});

test("la hoja de ruta lleva teléfono y saldo, y otra empresa no ve nada", async () => {
  const { id } = await save();
  const [stop] = (await getTrip(a, id))!.stops;
  expect(stop.phone).toBe("+52 33 1234 5678");
  expect(stop.owed).toMatch(/^\$100\.00 · vence /);
  const other = await newCompany();
  expect(await getTrip(other, id)).toBeNull();
  expect((await listVisits(other, params())).total).toBe(0);
  await expect(trips.startTrip(other, id, 1000)).rejects.toThrow("no existe");
  const mine = a;
  a = other;
  await expect(save()).rejects.toThrow("El vehículo no existe");
  a = mine;
});

test("un chofer solo ve y registra sus viajes", async () => {
  const { companyId, userId } = a;
  const { id } = await save();
  const me = { ...a, permissions: ["delivery.drive"] };
  // Sin ligarlo a su usuario, no es suyo.
  expect(await listMyTrips(me)).toEqual([]);
  expect(await getTrip(me, id, true)).toBeNull();
  await expect(trips.startTrip(me, id, 1000)).rejects.toThrow("no existe");

  const membership = await db.membership.findFirstOrThrow({ where: { companyId, userId } });
  const expired = new Date(addDays(today(), -1));
  await db.driver.update({
    where: { id: driver },
    data: { membershipId: membership.id, licenseExpiresAt: expired },
  });
  expect(await listMyTrips(me)).toMatchObject([{ id, status: "DRAFT", orders: 2 }]);
  // Ligado, pero sin el permiso.
  const none = { ...a, permissions: [] };
  expect(await getTrip(none, id, true)).toBeNull();
  await expect(trips.startTrip(none, id, 1000)).rejects.toThrow("no existe");

  // No puede aceptar por su cuenta que su licencia esté vencida.
  await expect(trips.startTrip(me, id, 1000, true)).rejects.toThrow("Pide a la oficina");
  await db.driver.update({ where: { id: driver }, data: { licenseExpiresAt: null } });
  await trips.startTrip(me, id, 1000);
  await trips.registerVisit(me, id, orders[0], visit({}));
  await trips.undoVisit(me, id, orders[0], true);
  for (const order of orders) await trips.registerVisit(me, id, order, visit({}));
  await trips.finishTrip(me, id, 1020);
  expect(await listMyTrips(me)).toMatchObject([{ id, status: "DONE", delivered: 2 }]);

  // Reasignado a otro chofer, deja de ser suyo.
  const other = await db.driver.create({ data: { companyId, name: "Caro" } });
  await db.trip.update({ where: { id }, data: { driverId: other.id } });
  expect(await getTrip(me, id, true)).toBeNull();
});

const PHOTO = "data:image/jpeg;base64,/9j/4AAQ";
const SIGNATURE = "data:image/png;base64,iVBORw0K";
const LOCATION = { lat: 20.67, lng: -103.35, accuracy: 12 };

test("foto y firma se guardan en Cloudinary y solo las ve quien debe", async () => {
  // El texto que se firma, según el ejemplo de la documentación de Cloudinary.
  const text =
    "eager=w_400,h_300,c_pad|w_260,h_200,c_crop&public_id=sample_image&timestamp=1315060510abcd";
  expect(
    sign(
      {
        timestamp: "1315060510",
        public_id: "sample_image",
        eager: "w_400,h_300,c_pad|w_260,h_200,c_crop",
      },
      "abcd",
    ),
  ).toBe(createHash("sha256").update(text).digest("hex"));

  vi.stubEnv("CLOUDINARY_URL", "cloudinary://123:secreto@nube");
  const cloudinary = vi.fn<typeof fetch>(async () => new Response("imagen"));
  vi.stubGlobal("fetch", cloudinary);
  const { id } = await save();
  await trips.startTrip(a, id, 1000);
  const values = visit({ photo: PHOTO, signature: SIGNATURE, location: LOCATION });

  // A quien no le toca, ni siquiera se sube.
  const other = { ...a, userId: "otro", permissions: ["delivery.drive"] };
  await expect(trips.registerVisit(other, id, orders[0], values)).rejects.toThrow("no existe");
  expect(cloudinary).not.toHaveBeenCalled();

  // Si Cloudinary falla no se registra, para poder reintentar.
  vi.spyOn(console, "error").mockImplementation(() => {});
  cloudinary.mockResolvedValueOnce(new Response("", { status: 500 }));
  await expect(trips.registerVisit(a, id, orders[0], values)).rejects.toThrow("sin ella");
  expect(await stage(orders[0])).toBe("ON_ROUTE");

  cloudinary.mockClear();
  await trips.registerVisit(a, id, orders[0], values);
  const uploads = cloudinary.mock.calls.map(([url, init]) => {
    expect(url).toBe("https://api.cloudinary.com/v1_1/nube/image/upload");
    return Object.fromEntries((init!.body as FormData).entries());
  });
  expect(uploads).toHaveLength(2);
  expect(uploads[0]).toMatchObject({ type: "authenticated", api_key: "123", file: PHOTO });
  expect(JSON.stringify(uploads)).not.toContain("secreto");

  const { evidence } = (await getTrip(a, id))!.stops[0];
  expect(evidence).toMatchObject({ photo: true, signature: true, location: LOCATION });
  expect(await readEvidence(a, evidence!.id, "foto")).toBeTruthy();
  expect(await readEvidence(other, evidence!.id, "foto")).toBeNull();
  expect(await readEvidence(await newCompany(), evidence!.id, "firma")).toBeNull();

  // Lo no entregado lleva foto, pero no firma; deshacer quita la evidencia.
  await trips.registerVisit(
    a,
    id,
    orders[1],
    visit({ result: "FAILED", reason: "Cerrado", photo: PHOTO, signature: SIGNATURE }),
  );
  const failed = async () => (await getTrip(a, id))!.stops[1].evidence;
  expect(await failed()).toMatchObject({ photo: true, signature: false, location: null });
  await trips.undoVisit(a, id, orders[1], true);
  expect(await failed()).toBeNull();
});

test("sin Cloudinary se entrega igual, y solo se aceptan imágenes", async () => {
  vi.stubEnv("CLOUDINARY_URL", "");
  expect(hasStorage()).toBe(false);
  const { id } = await save();
  await trips.startTrip(a, id, 1000);
  await trips.registerVisit(a, id, orders[0], visit({ location: LOCATION }));
  expect((await getTrip(a, id))!.stops[0].evidence).toMatchObject({ photo: false });
  // Una dirección haría que Cloudinary la descargara.
  expect(() => visit({ photo: "https://example.com/x.jpg" })).toThrow("no es válida");
  expect(() => visit({ photo: `${PHOTO}${"A".repeat(700_000)}` })).toThrow("muy grande");
});

test("guarda la ruta estimada, con la hora en un solo formato", async () => {
  const stop = { cargoId: orders[0], cargoLabel: "", km: "12.5", arrivalTime: "915" };
  const { id } = await save([], null, {
    departTime: "8:30",
    federalRoad: "OVER_30",
    stops: [stop],
  });
  const trip = (await getTrip(a, id))!;
  expect(trip.values).toMatchObject({
    departTime: "08:30",
    federalRoad: "OVER_30",
    stops: [{ km: "12.5", arrivalTime: "09:15" }],
  });
  const ok = (changes: object) => tripSchema.safeParse({ ...trip.values, ...changes }).success;
  expect(ok({})).toBe(true);
  for (const departTime of ["24:00", "8", "8:60", "12:5"]) expect(ok({ departTime })).toBe(false);
  for (const km of ["0", "-1", "1.234"]) expect(ok({ stops: [{ ...stop, km }] })).toBe(false);
});

test("avisa qué le falta al viaje para su Carta Porte", async () => {
  const { companyId } = a;
  const unit = await db.unit.findFirstOrThrow({ where: { companyId, name: "Pieza" } });
  const product = await db.product.create({
    data: { companyId, sku: "M", name: "Martillo", type: "GOOD", unitId: unit.id },
  });
  await db.saleLine.create({
    data: {
      companyId,
      saleId: orders[0],
      productId: product.id,
      position: 0,
      name: "Martillo",
      sku: "M",
      symbol: "pza",
      movesStock: true,
      quantity: 2,
      source: "BASE",
      sourceName: "",
      unitPrice: 50,
      discount: 0,
      taxes: [],
      subtotal: 100,
      total: 100,
    },
  });
  const { id } = await save([orders[0]], null, { federalRoad: "UP_TO_30" });
  const check = async () => (await tripWaybill(a, id))!;
  const missing = async () =>
    Object.fromEntries((await check()).missing.map((m) => [m.label, m.items]));
  // Sin la configuración del vehículo no se sabe.
  expect((await check()).needed).toBeNull();
  expect(await missing()).toMatchObject({
    Viaje: ["hora de salida", "kilómetros de cada entrega", "hora de llegada de cada entrega"],
    "Sucursal Matriz": ["estado", "código postal"],
    "Dirección de Cliente": ["estado", "código postal"],
    Beto: ["RFC", "número de licencia"],
    Martillo: expect.arrayContaining(["clave SAT", "peso"]),
  });
  expect((await check()).special).toEqual([]);

  const customer = await db.contact.findFirstOrThrow({ where: { companyId, name: "Cliente" } });
  const address = await db.contactAddress.create({
    data: {
      contactId: customer.id,
      kind: "DELIVERY",
      position: 0,
      label: "Bodega",
      street: "Uno 1",
      state: "Jalisco",
      zip: "44100",
      country: "México",
    },
  });
  await db.sale.update({ where: { id: orders[0] }, data: { deliveryAddressId: address.id } });
  await db.vehicle.update({ where: { id: vehicle }, data: { satConfig: "C3" } });
  await db.unit.update({ where: { id: unit.id }, data: { satCode: "H87" } });
  await db.product.update({
    where: { id: product.id },
    data: { satCode: "27111602", weightKg: "0.5", specialCargo: true },
  });
  const now = await missing();
  // Lo que no tiene la copia de la venta sale de la dirección del cliente.
  expect(now).not.toHaveProperty("Dirección de Cliente");
  expect(now).not.toHaveProperty("Martillo");
  expect(await check()).toMatchObject({ needed: true, special: ["Martillo"], origins: ["Matriz"] });
  // Los enlaces solo salen para quien puede abrirlos.
  const limited = (await tripWaybill({ ...a, permissions: ["delivery.read"] }, id))!;
  expect(limited.missing.every((m) => !m.href)).toBe(true);
  expect(await tripWaybill({ ...a, companyId: "otra" }, id)).toBeNull();
});

/** Un viaje con todos sus datos y SW simulado; guarda lo que se le envía. */
async function readyTrip(other: object = {}) {
  const { companyId } = a;
  const sent: string[] = [];
  vi.stubEnv("SW_SAPIEN_ENV", "test");
  vi.stubEnv("SW_SAPIEN_TOKEN", "x");
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (url.includes("/cancel/"))
      return Response.json({
        status: "success",
        data: { uuid: { [url.split("/")[6]]: "201" }, acuse: "<Acuse/>" },
      });
    if (url.endsWith(".svc"))
      return new Response(
        "<a:CodigoEstatus>S</a:CodigoEstatus><a:Estado>Cancelado</a:Estado><a:EstatusCancelacion>Cancelado sin aceptación</a:EstatusCancelacion>",
      );
    sent.push(String(init.body));
    return Response.json({
      status: "success",
      data: { uuid: randomUUID(), cfdi: "<cfdi/>", selloCFDI: "SELLO12345678" },
    });
  });
  const rfc = `EKU${randomUUID().slice(0, 9).replace("-", "0").toUpperCase()}`;
  await db.company.update({
    where: { id: companyId },
    data: { taxId: rfc, legalName: "Escuela Kemper", taxRegime: "601", fiscalZip: "42501" },
  });
  await db.branch.updateMany({ where: { companyId }, data: { state: "Jalisco", zip: "44100" } });
  await db.vehicle.update({
    where: { id: vehicle },
    data: {
      satConfig: "C3",
      grossTons: 12,
      year: 2024,
      permitType: "TPXX00",
      insurer: "Seguros Uno",
      policyNumber: "P-1",
    },
  });
  await db.driver.update({
    where: { id: driver },
    data: { taxId: "VAAM130719H60", licenseNumber: "LIC123" },
  });
  const unit = await db.unit.findFirstOrThrow({ where: { companyId, name: "Pieza" } });
  await db.unit.update({ where: { id: unit.id }, data: { satCode: "H87" } });
  const product = await db.product.create({
    data: {
      companyId,
      sku: "M",
      name: "Martillo",
      type: "GOOD",
      unitId: unit.id,
      satCode: "27111602",
      weightKg: "0.5",
    },
  });
  for (const [i, saleId] of orders.entries()) {
    await db.sale.update({
      where: { id: saleId },
      data: {
        deliverTo: {
          label: "Bodega",
          street: "Uno 1",
          state: "Nuevo León",
          zip: "64000",
          country: "México",
        },
      },
    });
    await db.saleLine.create({
      data: {
        companyId,
        saleId,
        productId: product.id,
        position: 0,
        name: "Martillo",
        sku: "M",
        symbol: "pza",
        movesStock: true,
        quantity: i + 2,
        source: "BASE",
        sourceName: "",
        unitPrice: 50,
        discount: 0,
        taxes: [],
        subtotal: 100,
        total: 100,
      },
    });
  }
  const values = {
    departTime: "22:00",
    federalRoad: "OVER_30",
    stops: [
      { cargoId: orders[0], cargoLabel: "", km: "100.5", arrivalTime: "23:30" },
      { cargoId: orders[1], cargoLabel: "", km: "20", arrivalTime: "01:00" },
    ],
    ...other,
  };
  const { id } = await save(orders, null, values);
  return { id, rfc, sent, values, product: product.id };
}

test("timbra la Carta Porte, la sustituye si el viaje cambia y la cancela", async () => {
  const { id, rfc, sent, values } = await readyTrip();
  const stamp = (replacesId: string | null = null) =>
    stampTrip(a, { tripId: id, replacesId }, true);
  await expect(stampTrip(a, { tripId: id, replacesId: null })).rejects.toThrow("Se timbrará");
  expect(await lacksWaybill(a, id)).toBe(true);
  const { id: first } = await stamp();
  expect(await lacksWaybill(a, id)).toBe(false);

  const { cfdi, waybill, folio } = (await getWaybill(a, first))!;
  expect(folio).toBe("CPO/00001");
  expect(cfdi).toMatchObject({
    TipoDeComprobante: "T",
    Moneda: "XXX",
    SubTotal: "0",
    Total: "0",
    LugarExpedicion: "44100",
    Receptor: { Rfc: rfc, DomicilioFiscalReceptor: "42501", UsoCFDI: "S01" },
    Conceptos: [{ ClaveProdServ: "27111602", Cantidad: "5", Importe: "0", ObjetoImp: "01" }],
  });
  const day = today();
  expect(waybill).toMatchObject({
    IdCCP: expect.stringMatching(/^CCC[0-9a-f]{5}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/),
    TotalDistRec: "120.50",
    Ubicaciones: [
      { IDUbicacion: "OR000001", FechaHoraSalidaLlegada: `${day}T22:00:00` },
      {
        IDUbicacion: "DE000001",
        RFCRemitenteDestinatario: "XAXX010101000",
        FechaHoraSalidaLlegada: `${day}T23:30:00`,
        Domicilio: { Estado: "NLE", CodigoPostal: "64000" },
      },
      { IDUbicacion: "DE000002", FechaHoraSalidaLlegada: `${addDays(day, 1)}T01:00:00` },
    ],
    Mercancias: {
      PesoBrutoTotal: "2.500",
      NumTotalMercancias: "1",
      Mercancia: [
        {
          PesoEnKg: "2.500",
          CantidadTransporta: [
            { Cantidad: "2", IDDestino: "DE000001" },
            { Cantidad: "3", IDDestino: "DE000002" },
          ],
        },
      ],
      Autotransporte: { NumPermisoSCT: "Permiso no contemplado en el catálogo" },
    },
  });
  expect(waybill!.Ubicaciones[0]).not.toHaveProperty("DistanciaRecorrida");
  expect(waybill!.Mercancias.Mercancia[0]).not.toHaveProperty("MaterialPeligroso");
  expect(sent).toHaveLength(1);

  // No se mezcla con las facturas de venta.
  expect((await listSaleInvoices(a, params())).total).toBe(0);
  expect(await getSaleInvoice(a, first)).toBeNull();

  await expect(stamp()).rejects.toThrow("Ya existe CPO/00001");
  await expect(trips.cancelTrip(a, id, true)).rejects.toThrow("Cancela primero CPO/00001");

  // Las notas no cuentan; otra hora sí.
  await save(orders, id, { ...values, notes: "Con cuidado" });
  expect(await lacksWaybill(a, id)).toBe(false);
  await save(orders, id, { ...values, departTime: "21:00" });
  expect(await lacksWaybill(a, id)).toBe(true);
  await expect(trips.startTrip(a, id, 1010)).rejects.toThrow("cambió después");
  const { id: second } = await stamp(first);
  expect((await getWaybill(a, second))!.cfdi.CfdiRelacionados).toMatchObject([
    { TipoRelacion: "04" },
  ]);
  expect(await tripWaybills(a, id, await tripWaybill(a, id))).toMatchObject([
    { folio: "CPO/00002", isCurrent: true, replaces: "CPO/00001" },
    { folio: "CPO/00001", outdated: false, replacement: "CPO/00002" },
  ]);
  await expect(stamp(second)).rejects.toThrow("Cancela primero CPO/00001");

  const reason = { cancelReason: "01", cancelNote: "" } as const;
  await expect(
    cancelSaleInvoice({ ...a, permissions: ["sale.cancelInvoice"] }, first, reason),
  ).rejects.toThrow("No tienes permiso");
  await cancelSaleInvoice(a, first, reason);
  expect((await getWaybill(a, first))!.status).toBe("CANCELLED");

  await trips.startTrip(a, id, 1010);
  await expect(
    cancelSaleInvoice(a, second, { cancelReason: "03", cancelNote: "" }),
  ).rejects.toThrow("va en ruta");
  await expect(stamp(second)).rejects.toThrow("ya no es un borrador");

  // Otro chofer u otra empresa no la ven.
  expect(await getWaybill({ ...a, permissions: ["delivery.drive"] }, second)).toBeNull();
  expect(await getWaybill({ ...a, companyId: "otra" }, second)).toBeNull();
});

test("sin la Carta Porte que necesita, el chofer no sale y la oficina dice por qué", async () => {
  const { id, product } = await readyTrip();
  const member = await db.membership.findFirstOrThrow({ where: { companyId: a.companyId } });
  await db.driver.update({ where: { id: driver }, data: { membershipId: member.id } });
  const mine = { ...a, permissions: ["delivery.drive"] } as Ctx;
  await expect(trips.startTrip(mine, id, 1010, true, "Prisa")).rejects.toThrow("Pide a la oficina");
  await expect(trips.startTrip(a, id, 1010)).rejects.toThrow("escribe por qué");

  const stamp = () => stampTrip(a, { tripId: id, replacesId: null }, true);
  await db.product.update({ where: { id: product }, data: { specialCargo: true } });
  await expect(stamp()).rejects.toThrow("material peligroso");
  await db.product.update({
    where: { id: product },
    data: { specialCargo: false, maybeHazardous: true },
  });
  await db.driver.update({ where: { id: driver }, data: { licenseNumber: null } });
  await expect(stamp()).rejects.toThrow("Beto: número de licencia");

  await trips.startTrip(a, id, 1010, false, "No hay sistema");
  const logs = await db.auditLog.findMany({ where: { companyId: a.companyId, entityId: id } });
  expect(JSON.stringify(logs)).toContain("No hay sistema");
});

test("sin carretera federal timbra un traslado sin Carta Porte, y es opcional", async () => {
  const { id } = await readyTrip({ federalRoad: "NO_FEDERAL" });
  expect(await lacksWaybill(a, id)).toBe(false);
  const { id: waybill } = await stampTrip(a, { tripId: id, replacesId: null }, true);
  const found = (await getWaybill(a, waybill))!;
  expect(found.cfdi.Complemento).toBeUndefined();
  expect(found.cfdi).toMatchObject({ TipoDeComprobante: "T", Conceptos: [{ Cantidad: "5" }] });
  await trips.startTrip(a, id, 1010);
});
