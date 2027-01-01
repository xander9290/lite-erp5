import { expect, test } from "vitest";
import { needsWaybill } from "@/core/fleet";
import { expiryState, mostUrgent, type Next } from "@/modules/fleet/expiry";
import { vehicleMissing, vehicleSchema, type VehicleValues } from "@/modules/fleet/schemas";

const vehicle = (changes: Partial<VehicleValues> = {}): VehicleValues => ({
  name: "Camioneta",
  plates: "ABC-12-34",
  brand: "",
  model: "",
  year: "",
  maxLoadKg: "",
  odometer: "",
  driverId: "",
  satConfig: "",
  grossTons: "",
  permitType: "",
  permitNumber: "",
  insurer: "",
  policyNumber: "",
  policyExpiresAt: "",
  active: true,
  ...changes,
});

test("vencimientos: el último día vale y avisa desde 30 días antes", () => {
  expect(expiryState("2026-12-30", "2026-12-31")).toBe("expired");
  expect(expiryState("2026-12-31", "2026-12-31")).toBe("soon");
  expect(expiryState("2027-01-30", "2026-12-31")).toBe("soon");
  expect(expiryState("2027-01-31", "2026-12-31")).toBe("valid");
});

test("el próximo servicio es lo más urgente, por fecha o por kilometraje", () => {
  const next = (type: string, nextDate: string, nextOdometer: number | null = null): Next => ({
    ...{ type, nextDate, nextOdometer },
  });
  const pick = (last: Next[], odometer: number | null) => {
    const found = mostUrgent(last, odometer, "2026-12-31");
    return found && [found.type, found.state];
  };
  expect(pick([next("A", "")], 100)).toBeUndefined();
  expect(pick([next("A", "2027-06-01", 50_000)], 48_999)).toEqual(["A", "valid"]);
  expect(pick([next("A", "2027-06-01", 50_000)], 49_000)).toEqual(["A", "soon"]);
  expect(pick([next("A", "2027-06-01", 50_000)], 50_000)).toEqual(["A", "expired"]);
  expect(pick([next("A", "", 50_000)], null)).toEqual(["A", "valid"]);
  expect(pick([next("A", "2027-01-15"), next("B", "2027-06-01", 100)], 200)).toEqual([
    "B",
    "expired",
  ]);
});

test("las placas se guardan sin guiones ni espacios y los datos vacíos como null", () => {
  expect(vehicleSchema.parse(vehicle({ plates: " abc-12 34 " }))).toMatchObject({
    plates: "ABC1234",
    year: null,
    grossTons: null,
    policyExpiresAt: null,
  });
  for (const wrong of [
    { plates: "AB-1" },
    { year: "24" },
    { grossTons: "0" },
    { maxLoadKg: "0" },
    { satConfig: "T3S2" },
    { insurer: "AX" },
    { policyNumber: "12|34" },
  ])
    expect(vehicleSchema.safeParse(vehicle(wrong)).success).toBe(false);
});

test("dice qué falta para Carta Porte", () => {
  const ready = {
    year: "2024",
    satConfig: "VL",
    grossTons: "3.5",
    permitType: "TPAF02",
    insurer: "Seguros",
    policyNumber: "P-100",
  };
  expect(vehicleMissing(vehicle(ready))).toEqual(["número de permiso"]);
  expect(vehicleMissing(vehicle({ ...ready, permitType: "TPXX00" }))).toEqual([]);
});

test("la ruta y el vehículo dicen si el viaje necesita Carta Porte", () => {
  expect(needsWaybill(null, "VL")).toBeNull();
  expect(needsWaybill("NO_FEDERAL", "C3")).toBe(false);
  expect(["VL", "C2", "C3", null].map((c) => needsWaybill("UP_TO_30", c))).toEqual([
    false,
    false,
    true,
    null,
  ]);
  expect(needsWaybill("OVER_30", "VL")).toBe(true);
});
