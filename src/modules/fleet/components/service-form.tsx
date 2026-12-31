"use client";
import { SERVICE_TYPES } from "@/core/fleet";
import { Form, type Option } from "@/ui/form";
import { findWorkshops, saveService } from "../actions";
import { serviceSchema, type ServiceValues } from "../schemas";

type Props = {
  id?: string;
  values: ServiceValues;
  vehicles: Option[];
  readOnly?: boolean;
};

export function ServiceForm({ id, values, vehicles, readOnly }: Props) {
  return (
    <Form
      readOnly={readOnly}
      schema={serviceSchema}
      defaultValues={values}
      fields={[
        {
          name: "vehicleId",
          label: "Vehículo",
          section: "Servicio",
          type: "search",
          options: vehicles,
        },
        { name: "date", label: "Fecha", type: "date" },
        {
          name: "type",
          label: "Tipo",
          type: "select",
          options: Object.entries(SERVICE_TYPES).map(([value, label]) => ({ value, label })),
        },
        { name: "description", label: "Qué se hizo" },
        { name: "odometer", label: "Kilometraje", type: "integer" },
        ...(id
          ? [
              {
                name: "cancelled" as const,
                label: "Anulado",
                type: "checkbox" as const,
                help: "Deja de contar en el gasto y en los avisos.",
              },
            ]
          : []),
        {
          name: "supplierId",
          label: "Taller",
          section: "Taller y costo",
          type: "search",
          search: findWorkshops,
          labelName: "supplierLabel",
          help: "Uno de tus proveedores.",
        },
        { name: "reference", label: "Factura o nota" },
        {
          name: "cost",
          label: "Costo",
          type: "money",
          help: "Informativo: la deuda se captura en Facturas de proveedor.",
        },
        {
          name: "nextDate",
          label: "Fecha",
          section: "Próximo servicio",
          type: "date",
          help: "Reemplaza el próximo que pidió el servicio anterior del mismo tipo.",
        },
        {
          name: "nextOdometer",
          label: "Kilometraje",
          type: "integer",
          help: "Con ambos, cuenta lo que llegue primero.",
        },
      ]}
      onSubmit={(values) => saveService({ id: id ?? null, values })}
      successHref={id ? undefined : (savedId) => `/servicios/${savedId}`}
    />
  );
}
