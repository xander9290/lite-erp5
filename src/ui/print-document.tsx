import type { ReactNode } from "react";
import { PrintButton } from "./print-button";

type Props = {
  company: { name: string; taxId: string | null };
  title: string;
  folio: string;
  date: string;
  /** Aviso en rojo, como "Cancelada". */
  alert?: string | false;
  facts: [label: string, value: ReactNode][];
  columns: string[];
  /** La primera celda es texto; las demás van a la derecha. */
  rows: ReactNode[][];
  totals: { name: string; amount: string }[];
  notes?: string;
  /** Lo que va al pie, como el timbre de una factura. */
  children?: ReactNode;
};

/** Hoja imprimible de un documento. */
export function PrintDocument(props: Props) {
  const { company, title, folio, date, alert, facts, columns, rows, totals, notes, children } =
    props;
  const side = (i: number) => (i ? "text-right tabular-nums" : "");
  return (
    // Siempre claro: es una hoja de papel.
    <main
      data-theme="zephyr"
      className="mx-auto min-h-dvh max-w-4xl bg-base-100 p-8 text-sm text-base-content print:p-0"
    >
      <title>{`${title} ${folio}`}</title>
      <PrintButton />
      <header className="flex justify-between gap-6 border-b border-base-300 pb-4">
        <div>
          <p className="text-lg font-semibold">{company.name}</p>
          {company.taxId && <p>RFC: {company.taxId}</p>}
        </div>
        <div className="text-right">
          <h1 className="text-lg font-semibold">{title}</h1>
          <p>{folio}</p>
          <p>{date}</p>
          {alert && <p className="font-semibold text-error">{alert}</p>}
        </div>
      </header>
      <dl className="grid grid-cols-2 gap-2 py-4">
        {facts
          .filter(([, value]) => value)
          .map(([label, value]) => (
            <div key={label}>
              <dt className="text-xs opacity-70">{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
      </dl>
      <table className="table table-sm">
        <thead>
          <tr>
            {columns.map((c, i) => (
              <th key={c} className={side(i)}>
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((cells, r) => (
            <tr key={r} className="break-inside-avoid">
              {cells.map((cell, i) => (
                <td key={i} className={side(i)}>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {totals.length > 0 && (
        <dl className="mt-4 ml-auto grid w-64 break-inside-avoid grid-cols-2 gap-1 tabular-nums">
          {totals.map((t) => (
            <div key={t.name} className="contents last:font-semibold">
              <dt>{t.name}</dt>
              <dd className="text-right">{t.amount}</dd>
            </div>
          ))}
        </dl>
      )}
      {notes && <p className="mt-6 whitespace-pre-wrap">{notes}</p>}
      {children}
    </main>
  );
}
