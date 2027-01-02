"use client";
import { X } from "lucide-react";
import {
  useForm,
  useWatch,
  type FieldValues,
  type Path,
  type PathValue,
  type UseFormReturn,
} from "react-hook-form";
import type { Option } from "./form";
import { SearchField } from "./search-field";

type Props<T extends FieldValues> = {
  form: UseFormReturn<T>;
  name: Path<T>;
  id?: string;
  options: Option[];
  readOnly?: boolean;
};

/** Relación m2m: escribe para buscar y agregar etiquetas; Retroceso quita la última. */
export function TagsField<T extends FieldValues>({ form, name, id, options, readOnly }: Props<T>) {
  const value = useWatch({ control: form.control, name }) as string[];
  /** Lo que se está buscando, aparte de lo que guarda el formulario. */
  const adding = useForm({ defaultValues: { add: "" } });
  const change = (next: string[]) =>
    form.setValue(name, next as PathValue<T, Path<T>>, { shouldDirty: true });
  const available = options.filter((o) => !value.includes(o.value));
  return (
    <div
      className="input h-auto min-h-8 w-full flex-wrap gap-1.5 px-2 py-1 input-sm"
      onKeyDown={(e) => {
        const { target } = e;
        if (e.key !== "Backspace" || e.repeat || !value.length) return;
        if (target instanceof HTMLInputElement && !target.value) change(value.slice(0, -1));
      }}
    >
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
      {!readOnly && (
        <SearchField
          form={adding}
          name="add"
          id={id}
          tags
          options={available}
          onChoose={(v) => {
            adding.reset();
            change([...value, v]);
          }}
          invalid={false}
        />
      )}
    </div>
  );
}
