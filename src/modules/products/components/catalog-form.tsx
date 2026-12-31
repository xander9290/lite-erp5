"use client";
import { SAT_TAXES } from "@/core/sat";
import { SHIPPING_TYPES, type ShippingType } from "@/core/shipping";
import { Form, type Option } from "@/ui/form";
import { saveCatalog } from "../actions";
import {
  categorySchema,
  paymentTermSchema,
  shippingMethodSchema,
  taxSchema,
  unitSchema,
  type CatalogKind,
  type CatalogValues,
} from "../schemas";

type Props = {
  /** Categorías que pueden contenerla. */ parents?: Option[];
  kind: CatalogKind;
  id?: string;
  row?: CatalogValues;
  readOnly?: boolean;
};

export function CatalogForm({ kind, id = "", row, parents = [], readOnly }: Props) {
  const save = (input: CatalogValues) => saveCatalog({ id: id || null, input });
  const common = {
    readOnly,
    successHref: id ? undefined : (savedId: string) => `/catalogos/${kind}/${savedId}`,
  };
  const name = { name: "name", label: "Nombre" } as const;
  const active = {
    name: "active",
    label: "Activo",
    type: "checkbox",
    help: "Archivado no se puede elegir en registros nuevos.",
  } as const;
  switch (kind) {
    case "unidades":
      return (
        <Form
          {...common}
          schema={unitSchema}
          defaultValues={
            row?.kind === kind
              ? row.values
              : { name: "", symbol: "", satCode: "", allowsDecimals: false, active: true }
          }
          fields={[
            name,
            { name: "symbol", label: "Símbolo" },
            {
              name: "satCode",
              label: "Clave SAT",
              help: "Para facturar: H87 es pieza, KGM kilogramo, E48 servicio.",
            },
            {
              name: "allowsDecimals",
              label: "Permite decimales",
              type: "checkbox",
              help: "Por ejemplo, kilos sí y piezas no.",
            },
            active,
          ]}
          onSubmit={(values) => save({ kind, values })}
        />
      );
    case "categorias":
      return (
        <Form
          {...common}
          schema={categorySchema}
          defaultValues={row?.kind === kind ? row.values : { name: "", parentId: "", active: true }}
          fields={[
            name,
            {
              name: "parentId",
              label: "Dentro de",
              type: "search",
              options: parents,
              help: "Vacío la deja en el primer nivel. Admite hasta cuatro.",
            },
            active,
          ]}
          onSubmit={(values) => save({ kind, values })}
        />
      );
    case "impuestos":
      return (
        <Form
          {...common}
          schema={taxSchema}
          defaultValues={
            row?.kind === kind
              ? row.values
              : {
                  name: "",
                  rate: "",
                  kind: "TRANSFER" as const,
                  satTax: "" as const,
                  isDefault: false,
                  active: true,
                }
          }
          fields={[
            name,
            { name: "rate", label: "Tasa", type: "percent", places: 4 },
            {
              name: "kind",
              label: "Tipo",
              type: "select",
              options: [
                { value: "TRANSFER", label: "Traslado (se suma)" },
                { value: "WITHHOLDING", label: "Retención (se resta)" },
              ],
            },
            {
              name: "satTax",
              label: "Para el SAT es",
              type: "select",
              options: Object.entries(SAT_TAXES).map(([value, label]) => ({ value, label })),
              help: "Necesario para facturar.",
            },
            {
              name: "isDefault",
              label: "Agregar a los productos nuevos",
              type: "checkbox",
            },
            active,
          ]}
          onSubmit={(values) => save({ kind, values })}
        />
      );
    case "plazos":
      return (
        <Form
          {...common}
          schema={paymentTermSchema}
          defaultValues={row?.kind === kind ? row.values : { name: "", days: "", active: true }}
          fields={[name, { name: "days", label: "Días", type: "integer" }, active]}
          onSubmit={(values) => save({ kind, values })}
        />
      );
    case "envios":
      return (
        <Form
          {...common}
          schema={shippingMethodSchema}
          defaultValues={
            row?.kind === kind ? row.values : { name: "", type: "" as ShippingType, active: true }
          }
          fields={[
            name,
            {
              name: "type",
              label: "Tipo",
              type: "select",
              options: Object.entries(SHIPPING_TYPES).map(([value, t]) => ({
                value,
                label: `${t.label} (${t.logistic ? "logístico" : "servicio en tienda"})`,
              })),
              help: "Los logísticos piden la dirección de entrega del cliente.",
            },
            active,
          ]}
          onSubmit={(values) => save({ kind, values })}
        />
      );
  }
}
