"use client";
import { X } from "lucide-react";
import {
  useWatch,
  type FieldValues,
  type Path,
  type PathValue,
  type UseFormReturn,
} from "react-hook-form";
import type { Option } from "./form";

type Props<T extends FieldValues> = {
  form: UseFormReturn<T>;
  name: Path<T>;
  id?: string;
  options: Option[];
  readOnly?: boolean;
};

/** Relación m2m: etiquetas que se agregan y se quitan. */
export function TagsField<T extends FieldValues>({ form, name, id, options, readOnly }: Props<T>) {
  const value = useWatch({ control: form.control, name }) as string[];
  const change = (next: string[]) =>
    form.setValue(name, next as PathValue<T, Path<T>>, { shouldDirty: true });
  const available = options.filter((o) => !value.includes(o.value));
  return (
    <div className="input h-auto min-h-8 w-full flex-wrap gap-1.5 px-2 py-1 input-sm">
      {value
        .flatMap((v) => options.find((o) => o.value === v) ?? [])
        .map((o) => (
          <span key={o.value} className="badge gap-1 badge-soft badge-sm badge-primary">
            {o.label}
            {!readOnly && (
              <button
                type="button"
                className="cursor-pointer"
                aria-label={`Quitar ${o.label}`}
                onClick={() => change(value.filter((v) => v !== o.value))}
              >
                <X size={12} aria-hidden="true" />
              </button>
            )}
          </span>
        ))}
      <select
        id={id}
        className="min-w-24 flex-1 cursor-pointer bg-base-100 outline-none disabled:bg-transparent"
        value=""
        disabled={readOnly || !available.length}
        onChange={(e) => change([...value, e.target.value])}
      >
        <option value="">{available.length ? "Agregar…" : ""}</option>
        {available.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}
