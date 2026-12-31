import { beforeEach, expect, test } from "vitest";
import type { Ctx } from "@/core/context";
import { db } from "@/core/db";
import * as queries from "@/modules/fleet/queries";
import { driverSchema, serviceSchema, vehicleSchema } from "@/modules/fleet/schemas";
import * as service from "@/modules/fleet/service";
import { newCompany } from "./helpers";

let a: Ctx;
beforeEach(async () => {
  a = await newCompany();
});

const EMPTY = {
  ...{ brand: "", model: "", year: "", maxLoadKg: "", odometer: "", driverId: "", satConfig: "" },
  ...{ grossTons: "", permitType: "", permitNumber: "", insurer: "", policyNumber: "" },
  ...{ policyExpiresAt: "", active: true },
};
const vehicle = (name: string, plates: string, changes = {}) =>
  vehicleSchema.parse({ ...EMPTY, name, plates, ...changes });
const driver = (name: string, changes = {}) =>
  driverSchema.parse({
    ...{ name, phone: "", membershipId: "", taxId: "", licenseNumber: "", licenseType: "" },
    ...{ licenseExpiresAt: "", active: true, ...changes },
  });
const input = (vehicleId: string, changes = {}) => ({
  ...{ vehicleId, date: "2026-01-10", type: "PREVENTIVE", description: "Aceite", odometer: "" },
  ...{ supplierId: "", supplierLabel: "", reference: "", cost: "", nextDate: "" },
  ...{ nextOdometer: "", cancelled: false, ...changes },
});
const done = (vehicleId: string, changes = {}) => serviceSchema.parse(input(vehicleId, changes));
const list = (q = "", estado = "", sort = "") => ({ q, page: 1, filters: { estado }, sort });
const member = async ({ companyId }: Ctx) =>
  (await db.membership.findFirstOrThrow({ where: { companyId } })).id;

test("guarda un vehículo y lo devuelve como lo pide el formulario", async () => {
  const d = await service.saveDriver(a, null, driver("Ana"));
  const { id } = await service.saveVehicle(
    a,
    null,
    vehicle("Uno", "abc-12-34", {
      driverId: d.id,
      grossTons: "3.5",
      policyExpiresAt: "2027-01-31",
    }),
  );
  expect(await queries.getVehicle(a, id)).toMatchObject({
    plates: "ABC1234",
    driverId: d.id,
    grossTons: "3.5",
    policyExpiresAt: "2027-01-31",
    year: "",
  });
  const found = await queries.listVehicles(a, list("bc-12"));
  expect(found.rows.map((v) => v.driver?.name)).toEqual(["Ana"]);
});

test("las placas no se repiten en la empresa, ni con las archivadas", async () => {
  const { id } = await service.saveVehicle(a, null, vehicle("Uno", "ABC1234"));
  await service.saveVehicle(a, id, vehicle("Uno", "ABC1234", { active: false }));
  await expect(service.saveVehicle(a, null, vehicle("Dos", "ABC-1234"))).rejects.toThrow(
    "Esas placas ya las tiene Uno, que está archivado.",
  );
  await service.saveVehicle(await newCompany(), null, vehicle("Dos", "ABC1234"));
  expect((await queries.listVehicles(a, list())).total).toBe(0);
  expect((await queries.listVehicles(a, list("", "archivados"))).total).toBe(1);
});

test("un chofer archivado no se elige, pero se conserva donde ya estaba", async () => {
  const d = await service.saveDriver(a, null, driver("Ana"));
  const { id } = await service.saveVehicle(a, null, vehicle("Uno", "ABC1234", { driverId: d.id }));
  await service.saveDriver(a, d.id, driver("Ana", { active: false }));
  await service.saveVehicle(a, id, vehicle("Uno", "ABC1234", { driverId: d.id, brand: "Nissan" }));
  await expect(
    service.saveVehicle(a, null, vehicle("Dos", "XYZ9876", { driverId: d.id })),
  ).rejects.toThrow("archivado");
  expect(await queries.driverOptions(a)).toEqual([]);
  expect(await queries.driverOptions(a, d.id)).toHaveLength(1);
});

test("un usuario es un solo chofer y de la misma empresa", async () => {
  const membershipId = await member(a);
  const { id } = await service.saveDriver(a, null, driver("Ana", { membershipId }));
  await service.saveDriver(a, id, driver("Ana María", { membershipId }));
  await expect(service.saveDriver(a, null, driver("Luis", { membershipId }))).rejects.toThrow(
    "Ese usuario ya es de Ana María.",
  );
  const other = await newCompany();
  await expect(
    service.saveDriver(a, null, driver("Luis", { membershipId: await member(other) })),
  ).rejects.toThrow("El usuario no existe");
});

test("no se ven ni se tocan los de otra empresa", async () => {
  const other = await newCompany();
  const d = await service.saveDriver(other, null, driver("Ajeno"));
  const v = await service.saveVehicle(other, null, vehicle("Ajeno", "ABC1234"));
  expect(await queries.getDriver(a, d.id)).toBeNull();
  expect(await queries.getVehicle(a, v.id)).toBeNull();
  await expect(service.saveDriver(a, d.id, driver("X"))).rejects.toThrow("no existe");
  await expect(service.saveVehicle(a, v.id, vehicle("X", "ABC1234"))).rejects.toThrow("no existe");
  await expect(
    service.saveVehicle(a, null, vehicle("X", "ABC1234", { driverId: d.id })),
  ).rejects.toThrow("El chofer no existe");
});

test("los vencimientos ordenan con los vacíos al final", async () => {
  for (const [name, licenseExpiresAt] of [
    ["Sin", ""],
    ["Tarde", "2028-01-01"],
    ["Pronto", "2027-01-01"],
  ])
    await service.saveDriver(a, null, driver(name, { licenseExpiresAt }));
  const { rows } = await queries.listDrivers(a, list("", "", "licencia"));
  expect(rows.map((d) => d.name)).toEqual(["Pronto", "Tarde", "Sin"]);
});

test("el último servicio de cada tipo dice cuál sigue; un anulado no cuenta", async () => {
  const { id } = await service.saveVehicle(a, null, vehicle("Uno", "ABC1234"));
  const save = (changes: object) => service.saveService(a, null, done(id, changes));
  await save({ nextDate: "2026-06-01", cost: "100.50" });
  await save({ type: "TIRES", date: "2026-02-01", nextOdometer: "90000", cost: "50" });
  const summary = await queries.vehicleServices(a, id);
  expect(summary).toMatchObject({ count: 2, spent: "$150.50" });
  expect(summary.next).toMatchObject({ type: "PREVENTIVE", nextDate: "2026-06-01" });

  // El siguiente preventivo, sin próximo, deja solo el de llantas.
  const last = await save({ date: "2026-05-20" });
  expect((await queries.vehicleServices(a, id)).next).toMatchObject({ type: "TIRES" });
  await service.saveService(a, last.id, done(id, { date: "2026-05-20", cancelled: true }));
  const { rows } = await queries.listVehicles(a, list());
  expect(rows[0].next).toMatchObject({ type: "PREVENTIVE" });
  expect((await queries.vehicleServices(a, id)).count).toBe(2);
  expect((await queries.listServices(a, list("", "anulados"))).total).toBe(1);
});

test("el kilometraje del vehículo solo sube con los servicios", async () => {
  const { id } = await service.saveVehicle(a, null, vehicle("Uno", "ABC1234"));
  const odometer = async () => (await queries.getVehicle(a, id))?.odometer;
  const first = await service.saveService(a, null, done(id, { odometer: "50000" }));
  expect(await odometer()).toBe("50000");
  await service.saveService(a, null, done(id, { odometer: "40000" }));
  await service.saveService(a, null, done(id, { odometer: "60000", cancelled: true }));
  expect(await odometer()).toBe("50000");
  // Corregido a mano, volver a guardar el servicio sin cambiar su kilometraje no lo pisa.
  await service.saveVehicle(a, id, vehicle("Uno", "ABC1234", { odometer: "45000" }));
  await service.saveService(a, first.id, done(id, { odometer: "50000", reference: "F-1" }));
  expect(await odometer()).toBe("45000");
});

test("el servicio exige vehículo activo, taller proveedor y datos coherentes", async () => {
  const { id } = await service.saveVehicle(a, null, vehicle("Uno", "ABC1234"));
  const { companyId } = a;
  const customer = await db.contact.create({ data: { companyId, name: "X", isCustomer: true } });
  await expect(service.saveService(a, null, done(id, { supplierId: customer.id }))).rejects.toThrow(
    "El taller no existe",
  );
  const saved = await service.saveService(a, null, done(id));
  await service.saveVehicle(a, id, vehicle("Uno", "ABC1234", { active: false }));
  await expect(service.saveService(a, null, done(id))).rejects.toThrow("archivado");
  await service.saveService(a, saved.id, done(id, { cost: "10" }));
  expect(await queries.getService(a, saved.id)).toMatchObject({ cost: "10.00" });
  expect(await queries.getService(await newCompany(), saved.id)).toBeNull();
  for (const wrong of [
    { date: "2999-01-01" },
    { type: "" },
    { description: " " },
    { nextDate: "2026-01-10" },
    { odometer: "500", nextOdometer: "500" },
  ])
    expect(serviceSchema.safeParse(input(id, wrong)).success).toBe(false);
});
