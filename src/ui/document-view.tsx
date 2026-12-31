import type { ReactNode } from "react";

type FactsProps = {
  /** Los que no tienen valor no se muestran. */
  items: [label: string, value: ReactNode][];
  /** Texto largo, a todo lo ancho. */
  notes?: string | null;
};

/** Datos de un documento que ya no se edita. */
export function Facts({ items, notes }: FactsProps) {
  return (
    <dl className="grid gap-x-8 gap-y-3 border-b border-base-300 px-4 py-3 sm:grid-cols-3 lg:grid-cols-5">
      {items.map(
        ([label, value]) =>
          value && (
            <div key={label}>
              <dt className="text-xs opacity-70">{label}</dt>
              <dd className="font-medium">{value}</dd>
            </div>
          ),
      )}
      {notes && (
        <div className="col-span-full">
          <dt className="text-xs opacity-70">Notas</dt>
          <dd className="font-medium whitespace-pre-wrap">{notes}</dd>
        </div>
      )}
    </dl>
  );
}

type Column<T> = { label: string; render: (row: T) => ReactNode; numeric?: boolean };

type RowsProps<T> = {
  rows: T[];
  /** Las que son `false` no se muestran. */
  columns: (Column<T> | false)[];
  /** Filas anuladas, en gris. */
  dimmed?: (row: T) => boolean;
  /** Lo que se puede hacer con cada fila, en una última columna. */
  action?: (row: T) => ReactNode;
};

/** Tabla corta de solo lectura; para listas con búsqueda y páginas, `DataTable`. */
export function Rows<T>({ rows, columns, dimmed, action }: RowsProps<T>) {
  const shown = columns.filter((c) => !!c);
  const side = (c: Column<T>) => (c.numeric ? "text-right" : "");
  return (
    // Sin `shrink-0` la hoja la aplasta cuando no cabe todo.
    <div className="shrink-0 overflow-x-auto">
      <table className="table table-sm">
        <thead>
          <tr>
            {shown.map((c) => (
              <th key={c.label} className={`px-4 py-3 ${side(c)}`}>
                {c.label}
              </th>
            ))}
            {action && <th aria-label="Acciones" />}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i} className={dimmed?.(row) ? "opacity-60" : ""}>
              {shown.map((c) => (
                <td key={c.label} className={`px-4 ${side(c)} ${c.numeric ? "tabular-nums" : ""}`}>
                  {c.render(row)}
                </td>
              ))}
              {action && <td className="px-4 text-right">{action(row)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Subtotal, impuestos y total al pie de un documento. */
export function Amounts({ items }: { items: { name: string; amount: ReactNode }[] }) {
  return (
    <dl className="ml-auto grid grid-cols-2 gap-x-8 gap-y-1 px-4 py-3 text-sm tabular-nums">
      {items.map((t) => (
        <div key={t.name} className="contents last:font-semibold">
          <dt>{t.name}</dt>
          <dd className="text-right">{t.amount}</dd>
        </div>
      ))}
    </dl>
  );
}
