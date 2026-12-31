"use client";
import { transportPermitOptions, vehicleConfigOptions } from "@/core/sat";
import { Form, type Option } from "@/ui/form";
import { saveDriver, saveVehicle } from "../actions";
import {
  driverMissing,
  driverSchema,
  vehicleMissing,
  vehicleSchema,
  type DriverValues,
  type VehicleValues,
} from "../schemas";

const NEW_VEHICLE: VehicleValues = {
  name: "",
  plates: "",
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
};

const NEW_DRIVER: DriverValues = {
  name: "",
  phone: "",
  membershipId: "",
  taxId: "",
  licenseNumber: "",
  licenseType: "",
  licenseExpiresAt: "",
  active: true,
};

const active = {
  name: "active" as const,
  label: "Activo",
  type: "checkbox" as const,
  help: "Desactívalo para archivarlo.",
};

const missingText = (missing: string[]) =>
  missing.length ? `Para Carta Porte falta: ${missing.join(", ")}.` : "Completo para Carta Porte.";

type VehicleFormProps = {
  id?: string;
  vehicle?: VehicleValues;
  drivers: Option[];
  readOnly?: boolean;
};

export function VehicleForm({ id, vehicle, drivers, readOnly }: VehicleFormProps) {
  return (
    <Form
      readOnly={readOnly}
      schema={vehicleSchema}
      defaultValues={vehicle ?? NEW_VEHICLE}
      fields={[
        {
          name: "name",
          label: "Nombre",
          section: "Datos generales",
          help: "O número económico, como Camioneta 2.",
        },
        { name: "plates", label: "Placas" },
        { name: "brand", label: "Marca" },
        { name: "model", label: "Modelo" },
        { name: "year", label: "Año" },
        { name: "maxLoadKg", label: "Carga en kg", type: "integer" },
        {
          name: "odometer",
          label: "Kilometraje",
          type: "integer",
          help: "El actual. Sube solo al registrar un servicio con uno mayor.",
        },
        {
          name: "driverId",
          label: "Chofer habitual",
          type: "search",
          options: drivers,
          help: "Se propondrá en sus viajes; se podrá elegir otro.",
        },
        ...(vehicle ? [active] : []),
        {
          name: "satConfig",
          label: "Configuración",
          section: "Carta Porte",
          type: "select",
          options: vehicleConfigOptions,
          help: (form) => missingText(vehicleMissing(form.watch())),
        },
        {
          name: "grossTons",
          label: "Peso bruto",
          type: "quantity",
          places: 2,
          help: "En toneladas: el vehículo con su carga máxima.",
        },
        {
          name: "permitType",
          label: "Permiso SICT",
          type: "search",
          options: transportPermitOptions,
          help: "Si no tiene, elige TPXX00.",
        },
        { name: "permitNumber", label: "Núm. de permiso" },
        {
          name: "insurer",
          label: "Aseguradora",
          help: "La que cubre la responsabilidad civil.",
        },
        { name: "policyNumber", label: "Póliza" },
        { name: "policyExpiresAt", label: "Vence la póliza", type: "date" },
      ]}
      onSubmit={(values) => saveVehicle({ id: id ?? null, values })}
      successHref={id ? undefined : (savedId) => `/vehiculos/${savedId}`}
    />
  );
}

type DriverFormProps = {
  id?: string;
  driver?: DriverValues;
  members: Option[];
  readOnly?: boolean;
};

export function DriverForm({ id, driver, members, readOnly }: DriverFormProps) {
  return (
    <Form
      readOnly={readOnly}
      schema={driverSchema}
      defaultValues={driver ?? NEW_DRIVER}
      fields={[
        { name: "name", label: "Nombre", section: "Datos generales" },
        { name: "phone", label: "Teléfono", type: "phone" },
        {
          name: "membershipId",
          label: "Usuario",
          type: "search",
          options: members,
          help: "Solo si usa el sistema.",
        },
        ...(driver ? [active] : []),
        {
          name: "taxId",
          label: "RFC",
          section: "Licencia y Carta Porte",
          help: (form) => missingText(driverMissing(form.watch())),
        },
        { name: "licenseNumber", label: "Núm. de licencia" },
        { name: "licenseType", label: "Tipo de licencia", help: "Como Federal B o Estatal C." },
        { name: "licenseExpiresAt", label: "Vence la licencia", type: "date" },
      ]}
      onSubmit={(values) => saveDriver({ id: id ?? null, values })}
      successHref={id ? undefined : (savedId) => `/choferes/${savedId}`}
    />
  );
}
