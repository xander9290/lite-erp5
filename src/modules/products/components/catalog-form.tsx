"use client";
import type { UseFormReturn } from "react-hook-form";
import type { z } from "zod";
import { BUTTON_COLORS } from "@/core/menu";
import { formatMoney } from "@/core/money";
import { SAT_TAXES } from "@/core/sat";
import { SHIPPING_TYPES, type ShippingType } from "@/core/shipping";
import { Form, type Option } from "@/ui/form";
import { findIngredients, saveCatalog } from "../actions";
import {
  categorySchema,
  modifierGroupSchema,
  paymentTermSchema,
  prepAreaSchema,
  shippingMethodSchema,
  taxSchema,
  unitSchema,
  type CatalogKind,
  type CatalogValues,
} from "../schemas";

const emptyModifier = {
  ...{ id: "", name: "", price: "" },
  ...{ ingredientId: "", ingredientLabel: "", quantity: "" },
};

type Props = {
  /** Categorías que pueden contenerla. */
  parents?: Option[];
  /** Áreas de preparación. */
  areas?: Option[];
  kind: CatalogKind;
  id?: string;
  row?: CatalogValues;
  readOnly?: boolean;
  /** Muestra lo que solo usan las cajas de restaurante. */
  restaurant?: boolean;
  canPrice?: boolean;
};

export function CatalogForm({
  kind,
  id = "",
  row,
  parents = [],
  areas = [],
  readOnly,
  restaurant,
  canPrice,
}: Props) {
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
        <Form<z.input<typeof categorySchema>>
          {...common}
          schema={categorySchema}
          defaultValues={
            row?.kind === kind
              ? row.values
              : {
                  name: "",
                  parentId: "",
                  color: "" as const,
                  position: "",
                  hasButton: true,
                  prepared: true,
                  areaId: "",
                  active: true,
                }
          }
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
            ...(restaurant
              ? [
                  {
                    name: "color" as const,
                    label: "Color",
                    section: "Botón en la caja",
                    type: "select" as const,
                    options: Object.entries(BUTTON_COLORS).map(([value, label]) => ({
                      value,
                      label,
                    })),
                    help: "Vacío usa el de la categoría superior.",
                  },
                  {
                    name: "position" as const,
                    label: "Orden",
                    type: "integer" as const,
                    help: "Los números menores van primero.",
                  },
                  {
                    name: "hasButton" as const,
                    label: "Mostrar en la caja",
                    type: "checkbox" as const,
                    help: "Apagado la oculta con todo lo que tiene dentro.",
                  },
                  {
                    name: "prepared" as const,
                    label: "Se prepara",
                    section: "Comandas",
                    type: "checkbox" as const,
                    help: "Apágalo en lo que se entrega sin avisar a nadie, como refrescos embotellados.",
                  },
                  {
                    name: "areaId" as const,
                    label: "Área",
                    type: "search" as const,
                    options: areas,
                    when: (form: UseFormReturn<z.input<typeof categorySchema>>) =>
                      !!form.watch("prepared"),
                    help: areas.length
                      ? `Vacío usa la de la categoría superior o, si no tiene, ${areas[0].label}.`
                      : undefined,
                  },
                ]
              : []),
          ]}
          onSubmit={(values) => save({ kind, values })}
        />
      );
    case "modificadores":
      return (
        <Form<z.input<typeof modifierGroupSchema>>
          {...common}
          schema={modifierGroupSchema}
          defaultValues={
            row?.kind === kind
              ? row.values
              : {
                  name: "",
                  minimum: "",
                  maximum: "",
                  modifiers: [emptyModifier],
                  active: true,
                }
          }
          fields={[
            { ...name, help: "Como Término, Extras o Sin…" },
            {
              name: "minimum",
              label: "Mínimo",
              type: "integer",
              help: "Cuántos hay que elegir. Vacío o 0 es opcional.",
            },
            { name: "maximum", label: "Máximo", type: "integer", help: "Vacío no tiene límite." },
            active,
            {
              name: "modifiers",
              label: "Opciones",
              type: "lines",
              ordered: true,
              emptyRow: emptyModifier,
              columns: [
                { name: "name", label: "Nombre, como Más aderezo", width: "min-w-56" },
                {
                  name: "price",
                  label: "Costo extra, con impuestos",
                  type: "money",
                  ...(!canPrice && {
                    numeric: true,
                    render: (i, form) => (
                      <span className="block px-2 text-right tabular-nums">
                        {formatMoney(form.getValues(`modifiers.${i}.price`) || "0")}
                      </span>
                    ),
                  }),
                },
                {
                  name: "ingredientId",
                  label: "Gasta",
                  width: "min-w-56",
                  search: { find: findIngredients, labelName: "ingredientLabel" },
                },
                { name: "quantity", label: "Cuánto, en su unidad", type: "quantity", places: 4 },
              ],
              help: "Gasta es el ingrediente que sale de las existencias con ese extra. Vacío no saca nada.",
            },
          ]}
          onSubmit={(values) => save({ kind, values })}
        />
      );
    case "areas":
      return (
        <Form
          {...common}
          schema={prepAreaSchema}
          defaultValues={row?.kind === kind ? row.values : { name: "", position: "", active: true }}
          fields={[
            { ...name, help: "Como Cocina, Barra o Postres." },
            {
              name: "position",
              label: "Orden",
              type: "integer",
              help: "Los números menores van primero. La primera recibe lo que no tiene área.",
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
