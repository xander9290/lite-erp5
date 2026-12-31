"use client";
import { useEffect, useEffectEvent, useState } from "react";
import { useForm } from "react-hook-form";
import { isIsoDate, periods, today } from "@/core/dates";
import { DateField } from "./date-field";

type Range = { from?: string; to?: string };
type Props = Range & { onChange: (range: Range) => void };

/** Filtro de fechas de una lista: un periodo conocido o dos fechas. */
export function DateRange({ from = "", to = "", onChange }: Props) {
  const options = periods(today());
  const known = options.findIndex((p) => p.from === from && p.to === to);
  const [custom, setCustom] = useState(false);
  const open = custom || (known < 0 && !!(from || to));
  return (
    <>
      <select
        aria-label="Fechas"
        className="select w-auto select-sm"
        value={open ? "custom" : known}
        onChange={(e) => {
          const { value } = e.target;
          setCustom(value === "custom");
          if (value !== "custom") onChange(options[Number(value)] ?? { from: "", to: "" });
        }}
      >
        <option value={-1}>Cualquier fecha</option>
        {options.map((p, i) => (
          <option key={p.label} value={i}>
            {p.label}
          </option>
        ))}
        <option value="custom">Elegir fechas…</option>
      </select>
      {open && <Dates from={from} to={to} onChange={onChange} />}
    </>
  );
}

function Dates({ from, to, onChange }: Required<Props>) {
  const form = useForm({ values: { from, to } });
  const apply = useEffectEvent((range: Range) => {
    if (range.from === from && range.to === to) return;
    // Mientras se escribe, espera a que ambas sean fechas o estén vacías.
    if ([range.from, range.to].every((d) => !d || isIsoDate(d))) onChange(range);
  });
  useEffect(
    () => form.subscribe({ formState: { values: true }, callback: ({ values }) => apply(values) }),
    [form],
  );
  return (["from", "to"] as const).map((name) => (
    <div key={name} className="w-36">
      <DateField form={form} name={name} accessibleLabel={name === "from" ? "Desde" : "Hasta"} />
    </div>
  ));
}
