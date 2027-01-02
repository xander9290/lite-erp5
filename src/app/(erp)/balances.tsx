import type { Filter } from "@/ui/list-filters";

/** Filtro de Por cobrar y Por pagar. */
export const stateFilter = (all: string): Filter => ({
  name: "estado",
  label: "Estado",
  options: [
    { value: "", label: all },
    { value: "vencida", label: "Con saldo vencido" },
    { value: "a-favor", label: "Con saldo a favor" },
  ],
});

/** Separa las ventas de contado de las de crédito. */
export const termsFilter: Filter = {
  name: "condicion",
  label: "Condición",
  options: [
    { value: "", label: "Contado y crédito" },
    { value: "contado", label: "Contado" },
    { value: "credito", label: "Crédito" },
  ],
};

/** Totales de lo que se debe, bajo el encabezado. */
export function Summary({
  label,
  owed,
  overdue,
  credit,
}: Record<"label" | "owed" | "overdue" | "credit", string>) {
  const summary = [
    { label, value: owed },
    { label: "Vencido", value: overdue, className: "text-error" },
    { label: "A favor", value: credit },
  ].filter((s) => s.value);
  return (
    <dl className="flex flex-wrap gap-x-10 gap-y-2">
      {summary.map((s) => (
        <div key={s.label}>
          <dt className="text-xs opacity-70">{s.label}</dt>
          <dd className={`text-lg font-semibold tabular-nums ${s.className ?? ""}`}>{s.value}</dd>
        </div>
      ))}
    </dl>
  );
}
