"use client";
import { Form } from "@/ui/form";
import { saveCustomField } from "../actions";
import { CUSTOM_FIELD_PLACES, CUSTOM_FIELD_TYPES } from "../custom-field-labels";
import { customFieldSchema, type CustomFieldValues } from "../schemas";

const options = (labels: Record<string, string>) =>
  Object.entries(labels).map(([value, label]) => ({ value, label }));

const EMPTY: CustomFieldValues = {
  entity: "CONTACT",
  label: "",
  type: "TEXT",
  options: [],
  required: false,
  position: "",
  active: true,
};

export function CustomFieldForm({ id, field }: { id?: string; field?: CustomFieldValues }) {
  return (
    <Form
      schema={customFieldSchema}
      defaultValues={field ?? EMPTY}
      fields={[
        { name: "label", label: "Nombre" },
        {
          name: "entity",
          label: "Aparece en",
          type: "select",
          options: options(CUSTOM_FIELD_PLACES),
          disabled: !!field,
        },
        {
          name: "type",
          label: "Tipo",
          type: "select",
          options: options(CUSTOM_FIELD_TYPES),
          disabled: !!field,
          help: "No se puede cambiar después de guardar.",
        },
        {
          name: "position",
          label: "Orden",
          type: "integer",
          help: "Los menores van primero. Vacío lo pone al final.",
        },
        {
          name: "required",
          label: "Obligatorio",
          type: "checkbox",
          help: "Se exige al crear o editar; no aplica a sí o no.",
        },
        ...(field
          ? [
              {
                name: "active" as const,
                label: "Activo",
                type: "checkbox" as const,
                help: "Al archivarlo deja de mostrarse, pero sus valores se conservan.",
              },
            ]
          : []),
        ...(!field || field.type === "SELECT"
          ? [
              {
                name: "options" as const,
                label: "Opciones",
                type: "lines" as const,
                emptyRow: { value: "" },
                columns: [{ name: "value", label: "Opción" }],
                help: field
                  ? "Los registros conservan la opción que ya tenían, aunque la quites."
                  : "Solo para el tipo Opciones.",
              },
            ]
          : []),
      ]}
      onSubmit={(values) => saveCustomField({ id: id ?? null, values })}
      successHref={(savedId) => (id ? undefined : `/campos/${savedId}`)}
    />
  );
}
