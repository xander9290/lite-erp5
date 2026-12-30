"use client";
import { Form } from "@/ui/form";
import { saveCatalog } from "../actions";
import {
  categorySchema,
  taxSchema,
  unitSchema,
  type CatalogKind,
  type CatalogValues,
} from "../schemas";

type Props = { kind: CatalogKind; id?: string; row?: CatalogValues; readOnly?: boolean };

export function CatalogForm({ kind, id = "", row, readOnly }: Props) {
  const save = (input: CatalogValues) => saveCatalog({ id: id || null, input });
  const common = { readOnly, successHref: `/catalogos/${kind}` };
  const name = { name: "name", label: "Nombre" } as const;
  const active = {
    name: "active",
    label: "Activo",
    type: "checkbox",
    help: "Archivado no se puede elegir en productos nuevos.",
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
              : { name: "", symbol: "", allowsDecimals: false, active: true }
          }
          fields={[
            name,
            { name: "symbol", label: "Símbolo" },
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
          defaultValues={row?.kind === kind ? row.values : { name: "", active: true }}
          fields={[name, active]}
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
              : { name: "", rate: "", kind: "TRANSFER" as const, isDefault: false, active: true }
          }
          fields={[
            name,
            { name: "rate", label: "Tasa (%)", inputMode: "decimal" },
            {
              name: "kind",
              label: "Tipo",
              type: "select",
              options: [
                { value: "TRANSFER", label: "Traslado (se suma)" },
                { value: "WITHHOLDING", label: "Retención (se resta)" },
              ],
            },
            { name: "isDefault", label: "Agregar a los productos nuevos", type: "checkbox" },
            active,
          ]}
          onSubmit={(values) => save({ kind, values })}
        />
      );
  }
}
