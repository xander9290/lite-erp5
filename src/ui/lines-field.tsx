"use client";
import { Plus, Trash2 } from "lucide-react";
import type { ReactNode } from "react";
import type { Option } from "./form";
import { SearchField } from "./search-field";
import {
  get,
  useFieldArray,
  type ArrayPath,
  type FieldArray,
  type FieldValues,
  type Path,
  type UseFormReturn,
} from "react-hook-form";

export type LineColumn<T extends FieldValues> = {
  name: string;
  label: string;
  type?: "text" | "email" | "date" | "checkbox";
  /** Busca un registro; `labelName` es la columna que guarda su nombre. */
  search?: {
    find: (q: string) => Promise<Option[]>;
    labelName: string;
    onChoose?: (value: string, row: number, form: UseFormReturn<T>) => void;
  };
  /** Celda propia, para lo calculado o con opciones distintas en cada fila. */
  render?: (row: number, form: UseFormReturn<T>) => ReactNode;
  /** Clase de ancho mínimo; por defecto "min-w-24". */
  width?: string;
};

type Props<T extends FieldValues> = {
  form: UseFormReturn<T>;
  name: Path<T>;
  columns: LineColumn<T>[];
  emptyRow: object;
  help?: ReactNode;
  readOnly?: boolean;
};

/** Relación o2m: filas editables dentro del formulario. */
export function LinesField<T extends FieldValues>({
  form,
  name,
  columns,
  emptyRow,
  help,
  readOnly,
}: Props<T>) {
  // `keyName` evita que react-hook-form pise el id de cada fila.
  const { fields, append, remove } = useFieldArray({
    control: form.control,
    name: name as unknown as ArrayPath<T>,
    keyName: "key",
  });
  const errors = form.formState.errors;
  const listError = get(errors, name) as
    | { message?: string; root?: { message?: string } }
    | undefined;
  const message = listError?.root?.message ?? listError?.message;
  return (
    <div className="flex min-w-0 flex-col gap-2">
      {fields.length > 0 && (
        <div className="overflow-x-auto rounded-box border border-base-300">
          <table className="lines table">
            <thead>
              <tr>
                <th className="w-10">#</th>
                {columns.map((c) => (
                  <th key={c.name}>{c.label}</th>
                ))}
                <th className="w-10">
                  <span className="sr-only">Quitar</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {fields.map((row, i) => (
                <tr key={row.key}>
                  <td className="tabular-nums opacity-60">{i + 1}</td>
                  {columns.map((c) => {
                    const path = `${name}.${i}.${c.name}` as Path<T>;
                    const error = (get(errors, path) as { message?: string } | undefined)?.message;
                    return (
                      <td
                        key={c.name}
                        className={c.width ?? (c.type === "checkbox" ? "text-center" : "min-w-24")}
                      >
                        {c.render ? (
                          c.render(i, form)
                        ) : c.search ? (
                          <SearchField
                            form={form}
                            name={path}
                            search={c.search.find}
                            labelName={`${name}.${i}.${c.search.labelName}` as Path<T>}
                            onChoose={(value) => c.search!.onChoose?.(value, i, form)}
                            accessibleLabel={`${c.label}, fila ${i + 1}`}
                            invalid={!!error}
                          />
                        ) : (
                          <input
                            type={c.type ?? "text"}
                            aria-label={`${c.label}, fila ${i + 1}`}
                            aria-invalid={!!error}
                            className={
                              c.type === "checkbox" ? "checkbox checkbox-sm" : "input input-sm w-full"
                            }
                            {...form.register(path)}
                          />
                        )}
                        {error && <p className="px-2 pb-1 text-xs text-error">{error}</p>}
                      </td>
                    );
                  })}
                  <td>
                    {!readOnly && (
                      <button
                        type="button"
                        className="btn btn-square btn-ghost btn-xs"
                        aria-label={`Quitar fila ${i + 1}`}
                        onClick={() => remove(i)}
                      >
                        <Trash2 size={14} aria-hidden="true" />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {message && <p className="text-sm text-error">{message}</p>}
      {help && <div className="text-sm">{help}</div>}
      {!readOnly && (
        <button
          type="button"
          className="btn btn-secondary btn-sm self-start"
          onClick={() => append(emptyRow as FieldArray<T, ArrayPath<T>>)}
        >
          <Plus size={15} aria-hidden="true" />
          Agregar línea
        </button>
      )}
      {readOnly && !fields.length && <p className="text-sm">Sin registros.</p>}
    </div>
  );
}
