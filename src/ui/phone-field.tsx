"use client";
import { useState } from "react";
import { useController, type FieldValues, type Path, type UseFormReturn } from "react-hook-form";
import { formatPhone } from "@/core/phone";

type Props<T extends FieldValues> = {
  form: UseFormReturn<T>;
  name: Path<T>;
  id?: string;
  accessibleLabel?: string;
  invalid?: boolean;
  describedBy?: string;
  disabled?: boolean;
  className?: string;
};

/** Teléfono que toma su formato al salir del campo; mientras se escribe no se toca. */
export function PhoneField<T extends FieldValues>(props: Props<T>) {
  const { form, name, className = "input input-sm w-full" } = props;
  const { field } = useController({ control: form.control, name });
  const [typed, setTyped] = useState<string>();
  return (
    <input
      ref={(el) => field.ref(el)}
      id={props.id}
      name={name}
      type="tel"
      autoComplete="off"
      placeholder="33 1234 5678"
      aria-label={props.accessibleLabel}
      aria-invalid={props.invalid}
      aria-describedby={props.describedBy}
      disabled={props.disabled}
      className={`${className} tabular-nums`}
      value={typed ?? formatPhone(String(field.value ?? ""))}
      onBlur={() => {
        setTyped(undefined);
        field.onBlur();
      }}
      onChange={(e) => {
        setTyped(e.target.value);
        field.onChange(e.target.value);
      }}
    />
  );
}
