import type { FieldValues, Path } from "react-hook-form";
import type { Field } from "./form";

export type CustomFieldDef = {
  id: string;
  label: string;
  type: "TEXT" | "NUMBER" | "DATE" | "BOOLEAN" | "SELECT";
  options: string[];
  required: boolean;
};

export type CustomValues = Record<string, string | boolean>;

/** Valores iniciales para el formulario a partir de lo guardado. */
export const customDefaults = (defs: CustomFieldDef[], stored: CustomValues = {}): CustomValues =>
  Object.fromEntries(defs.map((d) => [d.id, stored[d.id] ?? (d.type === "BOOLEAN" ? false : "")]));

/** Campos personalizados como campos de `Form`, bajo la clave `custom`. */
export const customFormFields = <T extends FieldValues>(
  defs: CustomFieldDef[],
  stored: CustomValues = {},
): Field<T>[] =>
  defs.map((d, i) => {
    const base = {
      name: `custom.${d.id}` as Path<T>,
      label: d.required && d.type !== "BOOLEAN" ? `${d.label} (obligatorio)` : d.label,
      section: i === 0 ? "Información adicional" : undefined,
    };
    switch (d.type) {
      case "BOOLEAN":
        return { ...base, type: "checkbox" };
      case "DATE":
        return { ...base, type: "date" };
      case "NUMBER":
        return { ...base, inputMode: "decimal" };
      case "SELECT": {
        // Incluye el valor guardado aunque su opción ya no exista.
        const values = new Set([...d.options, ...(stored[d.id] ? [String(stored[d.id])] : [])]);
        return {
          ...base,
          type: "select",
          options: [...values].map((v) => ({ value: v, label: v })),
        };
      }
      default:
        return base;
    }
  });
