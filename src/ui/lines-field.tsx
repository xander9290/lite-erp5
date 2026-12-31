"use client";
import { ArrowUp, Plus, Trash2 } from "lucide-react";
import { useEffect, useRef, type KeyboardEvent, type ReactNode } from "react";
import { focusSubmit } from "./focus";
import type { Option } from "./form";
import { DateField } from "./date-field";
import { isNumberKind, NumberField, type NumberKind } from "./number-field";
import { PhoneField } from "./phone-field";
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
  type?: "text" | "email" | "date" | "phone" | "checkbox" | NumberKind;
  /** Decimales que admite un número, si no son los de su tipo. */
  places?: number | ((row: number, form: UseFormReturn<T>) => number);
  /** Lo convierte en un menú con estas opciones. */
  options?: Option[];
  /** Busca un registro; `labelName` es la columna que guarda su nombre. */
  search?: {
    find: (q: string) => Promise<Option[]>;
    labelName: string;
    onChoose?: (value: string, row: number, form: UseFormReturn<T>) => void;
  };
  /** Celda propia, para lo calculado o con opciones distintas en cada fila. */
  render?: (row: number, form: UseFormReturn<T>) => ReactNode;
  /** Alinea el título de una celda propia a la derecha. */
  numeric?: boolean;
  /** Clase de ancho mínimo; por defecto "min-w-24". */
  width?: string;
};

type Props<T extends FieldValues> = {
  form: UseFormReturn<T>;
  name: Path<T>;
  columns: LineColumn<T>[];
  emptyRow: object;
  help?: ReactNode;
  /** El orden de las filas importa: se pueden subir. */
  ordered?: boolean;
  readOnly?: boolean;
};

const FIELD = "input:enabled, select:enabled";

/** Relación o2m: filas editables dentro del formulario. */
export function LinesField<T extends FieldValues>({
  form,
  name,
  columns,
  emptyRow,
  help,
  ordered,
  readOnly,
}: Props<T>) {
  // `keyName` evita que react-hook-form pise el id de cada fila.
  const { fields, append, remove, move } = useFieldArray({
    control: form.control,
    name: name as unknown as ArrayPath<T>,
    keyName: "key",
  });
  const body = useRef<HTMLTableSectionElement>(null);
  const add = useRef<HTMLButtonElement>(null);
  /** Fila que recibe el foco cuando cambie el número de filas. */
  const target = useRef<number>(undefined);
  // El foco propio de react-hook-form se salta los buscadores y cae en la segunda columna.
  useEffect(() => {
    if (target.current === undefined) return;
    const row = body.current?.rows[Math.min(target.current, fields.length - 1)];
    target.current = undefined;
    (row?.querySelector<HTMLElement>(FIELD) ?? add.current)?.focus();
  }, [fields.length]);

  /** Enter en una última línea vacía termina la captura. */
  function finish(e: KeyboardEvent<HTMLElement>) {
    const last = fields.length - 1;
    const input = e.target as HTMLInputElement;
    if (e.key !== "Enter" || !last || input !== body.current?.rows[last]?.querySelector(FIELD))
      return;
    if (input.value || input.hasAttribute("aria-activedescendant")) return;
    const row = form.getValues(`${name}.${last}` as Path<T>) as Record<string, unknown>;
    if (Object.entries(emptyRow).some(([key, value]) => row[key] !== value)) return;
    e.preventDefault();
    e.stopPropagation();
    const owner = input.form;
    remove(last);
    if (owner) focusSubmit(owner);
  }

  const errors = form.formState.errors;
  const listError = get(errors, name) as
    { message?: string; root?: { message?: string } } | undefined;
  const message = listError?.root?.message ?? listError?.message;
  return (
    <div data-lines className="flex min-w-0 flex-col">
      {fields.length > 0 && (
        <div className="overflow-x-auto">
          <table className="lines table">
            <thead>
              <tr>
                <th className="w-10">#</th>
                {columns.map((c) => (
                  <th
                    key={c.name}
                    className={isNumberKind(c.type) || c.numeric ? "text-right" : ""}
                  >
                    {c.label}
                  </th>
                ))}
                <th className="w-10">
                  <span className="sr-only">Quitar</span>
                </th>
              </tr>
            </thead>
            <tbody ref={body} onKeyDownCapture={finish}>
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
                        ) : c.options ? (
                          <select
                            aria-label={`${c.label}, fila ${i + 1}`}
                            aria-invalid={!!error}
                            className="select w-full select-sm"
                            {...form.register(path)}
                          >
                            <option value="">Elige</option>
                            {c.options.map((o) => (
                              <option key={o.value} value={o.value}>
                                {o.label}
                              </option>
                            ))}
                          </select>
                        ) : c.type === "date" ? (
                          <DateField
                            form={form}
                            name={path}
                            accessibleLabel={`${c.label}, fila ${i + 1}`}
                            invalid={!!error}
                          />
                        ) : c.type === "phone" ? (
                          <PhoneField
                            form={form}
                            name={path}
                            accessibleLabel={`${c.label}, fila ${i + 1}`}
                            invalid={!!error}
                          />
                        ) : isNumberKind(c.type) ? (
                          <NumberField
                            form={form}
                            name={path}
                            kind={c.type}
                            places={typeof c.places === "function" ? c.places(i, form) : c.places}
                            accessibleLabel={`${c.label}, fila ${i + 1}`}
                            invalid={!!error}
                          />
                        ) : (
                          <input
                            autoComplete="off"
                            type={c.type ?? "text"}
                            aria-label={`${c.label}, fila ${i + 1}`}
                            aria-invalid={!!error}
                            className={
                              c.type === "checkbox"
                                ? "checkbox checkbox-sm"
                                : "input input-sm w-full"
                            }
                            {...form.register(path)}
                          />
                        )}
                        {error && <p className="px-2 pb-1 text-xs text-error">{error}</p>}
                      </td>
                    );
                  })}
                  <td className="text-right whitespace-nowrap">
                    {!readOnly && ordered && i > 0 && (
                      <button
                        type="button"
                        className="btn btn-square btn-ghost btn-xs"
                        aria-label={`Subir fila ${i + 1}`}
                        onClick={() => move(i, i - 1)}
                      >
                        <ArrowUp size={14} aria-hidden="true" />
                      </button>
                    )}
                    {!readOnly && (
                      <button
                        type="button"
                        className="btn btn-square btn-ghost btn-xs"
                        aria-label={`Quitar fila ${i + 1}`}
                        onClick={(e) => {
                          // Con el teclado, el clic no trae posición.
                          if (e.detail === 0) target.current = i;
                          remove(i);
                        }}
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
      <div className="flex flex-wrap items-start gap-3 p-3 empty:hidden">
        {!readOnly && (
          <button
            ref={add}
            data-add-line
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => {
              target.current = fields.length;
              append(emptyRow as FieldArray<T, ArrayPath<T>>, { shouldFocus: false });
            }}
          >
            <Plus size={15} aria-hidden="true" />
            Agregar línea
          </button>
        )}
        {readOnly && !fields.length && <p className="text-sm">Sin registros.</p>}
        {(message || help) && (
          <div className="flex min-w-0 flex-1 basis-64 flex-col gap-1 text-sm">
            {message && <p className="text-error">{message}</p>}
            {help}
          </div>
        )}
      </div>
    </div>
  );
}
