import { z } from "zod";
import {
  decimal,
  oneOf,
  optionalPhone,
  optionalRfc,
  optionalText,
  requiredText,
  satKey,
} from "@/core/fields";
import { today } from "@/core/dates";
import { SERVICE_TYPES, type ServiceType } from "@/core/fleet";
import { TRANSPORT_PERMITS, VEHICLE_CONFIGS } from "@/core/sat";

const optionalId = z.string().transform((v) => v || null);
const optionalDate = z
  .union([z.literal(""), z.iso.date()], "Escribe una fecha válida")
  .transform((v) => v || null);

/** Texto para la Carta Porte: el SAT pide un largo mínimo y no admite "|". */
const satText = (min: number, max: number) =>
  optionalText(max)
    .refine((v) => !v || v.length >= min, `Escribe al menos ${min} caracteres`)
    .refine((v) => !v?.includes("|"), 'No puede llevar "|"');

const optionalNumber = (pattern: RegExp, message: string) =>
  z
    .string()
    .trim()
    .refine((v) => !v || pattern.test(v), message)
    .transform((v) => (v ? Number(v) : null));

const kilometers = optionalNumber(/^\d{1,7}$/, "Escribe los kilómetros, sin decimales");

export const vehicleSchema = z.object({
  name: requiredText("Escribe un nombre o número económico", 60),
  plates: z
    .string()
    .toUpperCase()
    .transform((v) => v.replace(/[\s-]/g, ""))
    .pipe(z.string().regex(/^[A-Z\d]{5,7}$/, "Escribe las placas: de 5 a 7 letras y números")),
  brand: optionalText(60),
  model: optionalText(60),
  year: optionalNumber(/^(19|20)\d{2}$/, "Escribe un año, como 2024"),
  maxLoadKg: optionalNumber(/^[1-9]\d{0,5}$/, "Escribe los kilos, sin decimales"),
  odometer: kilometers,
  driverId: optionalId,
  satConfig: satKey(oneOf(VEHICLE_CONFIGS), "Elige una configuración de la lista"),
  grossTons: z
    .union([z.literal(""), decimal(2, "Escribe las toneladas, como 3.5")])
    .refine((v) => !v || (Number(v) > 0 && Number(v) < 1000), "Escribe las toneladas, como 3.5")
    .transform((v) => v || null),
  permitType: satKey(oneOf(TRANSPORT_PERMITS), "Elige un permiso de la lista"),
  permitNumber: satText(1, 50),
  insurer: satText(3, 50),
  policyNumber: satText(3, 30),
  policyExpiresAt: optionalDate,
  active: z.boolean(),
});

export const driverSchema = z.object({
  name: requiredText("Escribe un nombre"),
  phone: optionalPhone,
  membershipId: optionalId,
  taxId: optionalRfc,
  licenseNumber: satText(6, 16),
  licenseType: optionalText(40),
  licenseExpiresAt: optionalDate,
  active: z.boolean(),
});

export const serviceSchema = z
  .object({
    vehicleId: z.string().min(1, "Elige un vehículo"),
    date: z.iso.date("Escribe una fecha válida"),
    type: z
      .string()
      .refine((v): v is ServiceType => Object.hasOwn(SERVICE_TYPES, v), "Elige el tipo"),
    description: requiredText("Escribe qué se hizo", 300),
    odometer: kilometers,
    supplierId: optionalId,
    /** Solo para mostrar el taller elegido. */
    supplierLabel: z.string(),
    reference: optionalText(60),
    cost: z
      .union([z.literal(""), decimal(2, "Escribe un importe válido, como 1500.50")])
      .transform((v) => v || null),
    nextDate: optionalDate,
    nextOdometer: kilometers,
    cancelled: z.boolean(),
  })
  .superRefine((s, ctx) => {
    const issue = (path: string, message: string) =>
      ctx.addIssue({ code: "custom", path: [path], message });
    if (s.date > today()) issue("date", "La fecha no puede ser futura");
    if (s.nextDate && s.nextDate <= s.date)
      issue("nextDate", "Debe ser después de la fecha del servicio");
    if (s.nextOdometer !== null && s.nextOdometer <= (s.odometer ?? 0))
      issue("nextOdometer", "Debe ser mayor que el kilometraje del servicio");
  });

export type VehicleValues = z.input<typeof vehicleSchema>;
export type VehicleInput = z.output<typeof vehicleSchema>;
export type ServiceValues = z.input<typeof serviceSchema>;
export type ServiceInput = z.output<typeof serviceSchema>;
export type DriverValues = z.input<typeof driverSchema>;
export type DriverInput = z.output<typeof driverSchema>;

const missing = (values: Record<string, unknown>, labels: Record<string, string>) =>
  Object.entries(labels)
    .filter(([name]) => !String(values[name] ?? "").trim())
    .map(([, label]) => label);

/** Lo capturado en el formulario o el registro guardado. */
type Of<T> = { [K in keyof T]?: unknown };

/** Datos del vehículo que faltan para una Carta Porte. */
export const vehicleMissing = (v: Of<VehicleValues>) =>
  missing(v, {
    year: "año",
    satConfig: "configuración",
    grossTons: "peso bruto",
    permitType: "permiso SICT",
    // Sin un permiso del catálogo, el SAT indica qué texto poner en su número.
    ...(v.permitType !== "TPXX00" && { permitNumber: "número de permiso" }),
    insurer: "aseguradora",
    policyNumber: "póliza",
  });

export const driverMissing = (d: Of<DriverValues>) =>
  missing(d, { taxId: "RFC", licenseNumber: "número de licencia" });
