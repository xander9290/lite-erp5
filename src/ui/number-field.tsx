"use client";
import { useEffect, useRef, useState } from "react";
import { useController, type FieldValues, type Path, type UseFormReturn } from "react-hook-form";

/** Tipos numéricos y sus decimales: los que siempre se ven y los que se pueden escribir. */
const KINDS = {
  money: { min: 2, max: 2, prefix: "$", suffix: "" },
  quantity: { min: 0, max: 4, prefix: "", suffix: "" },
  percent: { min: 0, max: 2, prefix: "", suffix: " %" },
  integer: { min: 0, max: 0, prefix: "", suffix: "" },
  number: { min: 0, max: 4, prefix: "", suffix: "" },
};

export type NumberKind = keyof typeof KINDS;

export const isNumberKind = (type: string | undefined): type is NumberKind =>
  !!type && Object.hasOwn(KINDS, type);

/** "1250.5" como "$1,250.50". Lo que no es un número se deja igual. */
export function formatNumber(text: string, kind: NumberKind) {
  const { min, prefix, suffix } = KINDS[kind];
  const [, sign, whole, decimals = ""] = /^(-?)(\d+)(?:\.(\d*))?$/.exec(text.trim()) ?? [];
  if (whole === undefined) return text;
  const groups = whole.replace(/^0+(?=\d)/, "").replace(/\B(?=(\d{3})+$)/g, ",");
  const rest = decimals.replace(/0+$/, "").padEnd(min, "0");
  return `${sign && "−"}${prefix}${groups}${rest && `.${rest}`}${suffix}`;
}

/** Deja solo un número con hasta `places` decimales; acepta pegar "$1,250.50". */
export function cleanNumber(text: string, places: number, negative = false) {
  const digits = text.replace(/[^\d.]/g, "");
  const [whole, ...rest] = digits.split(".");
  const sign = negative && text.trim().startsWith("-") ? "-" : "";
  return sign + whole + (places && rest.length ? `.${rest.join("").slice(0, places)}` : "");
}

type Props<T extends FieldValues> = {
  form: UseFormReturn<T>;
  name: Path<T>;
  kind: NumberKind;
  /** Decimales permitidos, si no son los del tipo. */
  places?: number;
  id?: string;
  accessibleLabel?: string;
  invalid?: boolean;
  describedBy?: string;
  disabled?: boolean;
  readOnly?: boolean;
  className?: string;
};

/** Número con formato al leerlo y sin él al escribirlo. El formulario guarda "1250.50". */
export function NumberField<T extends FieldValues>(props: Props<T>) {
  const { form, name, kind, places = KINDS[kind].max, className = "input input-sm w-full" } = props;
  const { field } = useController({ control: form.control, name });
  const [editing, setEditing] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (editing) input.current?.select();
  }, [editing]);
  const value = String(field.value ?? "");
  return (
    <input
      ref={(el) => {
        input.current = el;
        field.ref(el);
      }}
      id={props.id}
      name={name}
      type="text"
      inputMode={kind === "integer" ? "numeric" : "decimal"}
      autoComplete="off"
      aria-label={props.accessibleLabel}
      aria-invalid={props.invalid}
      aria-describedby={props.describedBy}
      disabled={props.disabled}
      readOnly={props.readOnly}
      className={`${className} text-right tabular-nums`}
      value={editing ? value : formatNumber(value, kind)}
      onFocus={() => setEditing(!props.readOnly)}
      onBlur={() => {
        setEditing(false);
        field.onBlur();
      }}
      onChange={(e) => field.onChange(cleanNumber(e.target.value, places, kind === "number"))}
    />
  );
}
